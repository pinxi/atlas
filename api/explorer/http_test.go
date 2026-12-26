package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

// Writes are only for just e2e's disposable Compose project.
func TestEntityHTTP(t *testing.T) {
	base := os.Getenv("EXPLORER_API")
	if base == "" || os.Getenv("ISOLATED_RECORD_TEST") != "1" {
		t.Skip("requires isolated catalog")
	}
	base = historicalFixture(t)
	client := http.Client{Timeout: 20 * time.Second}
	request := func(method, path string, body doc, status int, out any) {
		t.Helper()
		var payload io.Reader
		if body != nil {
			payload = bytes.NewReader(raw(body))
		}
		req, err := http.NewRequest(method, base+"/api/entities"+path, payload)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		resp, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		data, err := io.ReadAll(resp.Body)
		if err != nil {
			t.Fatal(err)
		}
		if resp.StatusCode != status && !(status == 200 && resp.StatusCode == 201) {
			t.Fatalf("%s %s: wanted %d, got %d %.500s", method, path, status, resp.StatusCode, data)
		}
		if status >= 400 {
			var failure doc
			if json.Unmarshal(data, &failure) != nil || str(failure["error"]) == "" {
				t.Fatalf("missing error: %.200s", data)
			}
		} else if s, ok := out.(*string); ok {
			*s = string(data)
		} else if err = json.Unmarshal(data, out); err != nil {
			t.Fatalf("%s %s: %v", method, path, err)
		}
	}
	get := func(path string, out any) { t.Helper(); request("GET", path, nil, 200, out) }
	const draft = "/Blueprint/private-api/1.1.0"
	const published = "/Blueprint/private-api/1.0.0"
	const compute = "/Blueprint/compute/1.0.0"
	var catalog []*Entity
	get("", &catalog)
	if len(catalog) != len(sample(t)) {
		t.Fatalf("returned %d catalog records", len(catalog))
	}
	var current Entity
	get(draft, &current)
	var recordYAML, specYAML string
	get(draft+"?format=yaml", &recordYAML)
	get(draft+"/specification?format=yaml", &specYAML)
	for text, want := range map[string]doc{recordYAML: objFrom(t, &current), specYAML: current.Specification} {
		parsed, err := parseDefinition(text)
		if err != nil || !reflect.DeepEqual(parsed, want) {
			t.Fatalf("YAML mismatch: %v %.250s", err, text)
		}
	}
	var eff resolved
	get(draft+"/effective", &eff)
	if eff.Origins["configuration.encrypted"] != "Blueprint/compute/1.0.0" || number(obj(eff.Specification["configuration"])["max"]) != 10 {
		t.Fatal(eff)
	}
	var findings doc
	get(published+"/eligibility", &findings)
	if !slices.ContainsFunc(list(findings["findings"]), func(d any) bool {
		f := obj(d)
		return obj(f["evidence"])["reference"] == "DEMO-ASG-ARTIFACT" && slices.Equal(refs(f["path"]), []string{published[1:], compute[1:]})
	}) {
		t.Fatal(findings)
	}
	var originalLinks, reloadedLinks []Edge
	get(draft+"/relationships", &originalLinks)
	var impactBefore, impactAfter []doc
	get(compute+"/impact", &impactBefore)
	for _, key := range []string{"Contract/orders/1.0.0", "Contract/orders/1.1.0", "Contract/banking/1.0.0"} {
		if !slices.ContainsFunc(impactBefore, func(d doc) bool { return d["key"] == key }) {
			t.Fatalf("missing consumer %s", key)
		}
	}
	var links []Edge
	get("/Contract/banking/1.0.0/relationships", &links)
	groups := map[string]string{}
	for _, e := range links {
		if strings.HasSuffix(e.From, "/settlement-worker") && strings.HasSuffix(e.To, "/msk") && e.Relationship == "BINDS_TO" {
			groups[str(e.Properties["scope"])] = str(e.Properties["consumerGroup"])
		}
	}
	if groups["Contract/banking/1.0.0#p3"] == "" || groups["Contract/banking/1.0.0#p4"] == "" || groups["Contract/banking/1.0.0#p3"] == groups["Contract/banking/1.0.0#p4"] {
		t.Fatal(groups)
	}
	seq := number(current.Audit["sequence"])
	request("POST", draft+"/validate", doc{"expected": seq, "yaml": "invalid: ["}, 400, nil)
	bad := strings.Replace(specYAML, "Blueprint/compute/1.0.0", "Blueprint/missing/1.0.0", 1)
	request("PUT", draft+"/specification", doc{"expected": seq, "yaml": bad}, 400, nil)
	changed := strings.Replace(specYAML, "max: 10", "max: 11", 1)
	edit := doc{"expected": seq, "yaml": changed}
	var preview resolved
	request("POST", draft+"/validate", edit, 200, &preview)
	if number(obj(preview.Specification["configuration"])["max"]) != 11 {
		t.Fatal(preview)
	}
	var saved Entity
	get(draft, &saved)
	if !reflect.DeepEqual(saved, current) {
		t.Fatal("preview persisted changes")
	}
	request("PUT", draft+"/specification", edit, 200, &saved)
	if number(saved.Audit["sequence"]) != seq+1 || number(obj(saved.Specification["configuration"])["max"]) != 11 {
		t.Fatal(saved)
	}
	request("PUT", draft+"/specification", edit, 409, nil)
	request("PUT", draft+"/specification", doc{"expected": seq + 1, "yaml": specYAML}, 200, &saved)
	if !reflect.DeepEqual(saved.Specification, current.Specification) {
		t.Fatal("draft restore failed")
	}
	get(compute+"/impact", &impactAfter)
	get(draft+"/relationships", &reloadedLinks)
	if !reflect.DeepEqual(originalLinks, reloadedLinks) {
		t.Fatal("relationship drift after rebuild")
	}
	if !reflect.DeepEqual(impactBefore, impactAfter) {
		t.Fatal("impact changed after graph rebuild")
	}
	purpose := str(current.Metadata["purpose"])
	patch := doc{"expected": seq + 2, "metadata": doc{"purpose": "Sandbox test"}}
	request("PATCH", draft+"/metadata", patch, 200, &saved)
	if saved.Metadata["purpose"] != "Sandbox test" || !reflect.DeepEqual(saved.Metadata["ownership"], current.Metadata["ownership"]) {
		t.Fatal(saved.Metadata)
	}
	request("PATCH", draft+"/metadata", patch, 409, nil)
	request("PATCH", draft+"/metadata", doc{"expected": seq + 3, "metadata": doc{"purpose": purpose}}, 200, &saved)

	// Exercise independent evidence on a product outside the legacy review fixture.
	const product = "/Product/amazon-ec2-auto-scaling/1.0.0"
	var before Entity
	get(product, &before)
	review := doc{"expected": before.Audit["sequence"], "type": "review", "domain": "Security", "actor": "Test board", "effectiveOn": "2025-01-01", "status": "Approved", "reference": "TEST-1", "notes": "Integration only"}
	saved = Entity{} // json.Unmarshal reuses maps when decoding into a populated struct.
	request("POST", product+"/reviews", review, 200, &saved)
	request("POST", product+"/reviews", review, 409, nil)
	var persisted Entity
	get(product, &persisted)
	last := latestDecision(list(persisted.Governance["reviews"]), "Security")
	if last["specificationDigest"] != specDigest(&before) || last["reference"] != "TEST-1" || str(last["recordedAt"]) == "" || !reflect.DeepEqual(persisted, saved) {
		t.Fatal(persisted)
	}

	// The two candidates must round-trip without writable generated fields.
	const choice = "/Contract/orders-database/0.1.0"
	var proposal Entity
	get(choice, &proposal)
	get(choice+"/specification?format=yaml", &specYAML)
	if strings.Contains(specYAML, "declarations:") || !strings.Contains(specYAML, "options:") {
		t.Fatal("expected keyed proposal")
	}
	version := number(proposal.Audit["sequence"])
	request("POST", choice+"/validate", doc{"expected": version, "yaml": strings.ReplaceAll(specYAML, "#S2", "#S3")}, 400, nil)
	request("POST", choice+"/validate", doc{"expected": version, "yaml": strings.ReplaceAll(specYAML, "dedicatedReader: true", "dedicatedReader: false")}, 400, nil)
	change := doc{"expected": version, "yaml": specYAML}
	request("POST", choice+"/validate", change, 200, &eff)
	request("PUT", choice+"/specification", change, 200, &saved)
	request("PUT", choice+"/specification", change, 409, nil)
	var roundTrip string
	get(choice+"/specification?format=yaml", &roundTrip)
	if roundTrip != specYAML {
		t.Fatal("option YAML drift")
	}
	const path = "/Contract/orders-data-modernization/1.0.0"
	var contract Entity
	get(path, &contract)
	get(path+"?format=yaml", &recordYAML)
	round, err := parseDefinition(recordYAML)
	if err != nil || !reflect.DeepEqual(round, objFrom(t, &contract)) || !strings.HasPrefix(recordYAML, "kind: Contract") {
		t.Fatal("contract YAML", err)
	}
	get(path+"/specification?format=yaml", &specYAML)
	n := number(contract.Audit["sequence"])
	request("PUT", path+"/specification", doc{"expected": n, "yaml": specYAML}, 409, nil)
	request("PATCH", path+"/metadata", doc{"expected": n, "metadata": doc{"owner": "blocked"}}, 409, nil)
	request("POST", path+"/validate", doc{"expected": n, "yaml": strings.ReplaceAll(specYAML, "M04", "M05")}, 400, nil)
	request("POST", path+"/validate", doc{"expected": n, "yaml": specYAML}, 200, &eff)
	if strings.Contains(specYAML, "states:") || !strings.Contains(specYAML, "implementations:") {
		t.Fatal("expected concise authored contract")
	}
	draftSpec, err := parseDefinition(specYAML)
	if err != nil {
		t.Fatal(err)
	}
	source := obj(draftSpec["baseline"])
	delete(source, "contract")
	delete(source, "state")
	source["source"] = "production"
	source["sequence"] = float64(1)
	request("POST", path+"/validate", doc{"expected": n, "yaml": render(draftSpec)}, 200, &eff)
	source["sequence"] = float64(99999999)
	request("POST", path+"/validate", doc{"expected": n, "yaml": render(draftSpec)}, 400, nil)
	var agreementLinks []Edge
	get(path+"/relationships", &agreementLinks)
	if !slices.ContainsFunc(agreementLinks, func(e Edge) bool {
		return e.From == contract.Key() && e.To == contract.Key()+"#target" && e.Relationship == "COMPRISES"
	}) {
		t.Fatal(agreementLinks)
	}
	receipt := doc{"expected": n, "collection": "approvals", "entry": doc{"requirement": "AP-01", "decision": "Approved", "reference": "TEST-ONLY"}}
	request("POST", path+"/reviews", doc{"expected": n, "collection": "approvals", "entry": doc{"requirement": "AC-01", "decision": "Approved", "reference": "TEST-ONLY"}}, 400, nil)
	var recorded Entity
	request("POST", path+"/reviews", receipt, 200, &recorded)
	request("POST", path+"/reviews", receipt, 409, nil)
	if specDigest(&contract) != specDigest(&recorded) || obj(list(recorded.Governance["approvals"])[0])["specificationDigest"] != specDigest(&contract) {
		t.Fatal("approval not bound to contract")
	}
	reloadedLinks = nil // Decode into fresh maps after the prior Blueprint check.
	get(path+"/relationships", &reloadedLinks)
	if !reflect.DeepEqual(agreementLinks, reloadedLinks) {
		t.Fatal("external decision changed projection")
	}

	const snap = "/Application/orders/"
	var target, other Entity
	get(snap+"1.1.0", &target)
	get(snap+"1.0.0", &other)
	selectOther := doc{"expected": other.Audit["sequence"], "previous": "1.1.0"}
	request("PUT", snap+"1.0.0/current", doc{"expected": other.Audit["sequence"], "previous": "1.0.0"}, 409, nil)
	request("PUT", snap+"1.0.0/current", selectOther, 200, &other)
	request("PUT", snap+"1.0.0/current", selectOther, 409, nil)
	get(snap+"1.1.0", &target)
	if other.Lifecycle["current"] != true || target.Lifecycle["current"] != false || len(list(other.Audit["selections"])) == 0 {
		t.Fatal("selection was not moved atomically")
	}
	request("PUT", snap+"1.1.0/current", doc{"expected": target.Audit["sequence"], "previous": "1.0.0"}, 200, &target)
	request("PUT", path+"/current", doc{"expected": recorded.Audit["sequence"], "previous": ""}, 409, nil)
}
