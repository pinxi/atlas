package main

import (
	"net/url"
	"reflect"
	"strings"
	"testing"
)

func TestDecisionGraphVocabulary(t *testing.T) {
	const (
		api      = "Application/orders#api"
		hosting  = "Application/orders#hosting"
		workload = "Blueprint/kubernetes-workload/1.0.0"
		secrets  = "Policy/dynamic-secrets/2"
		security = "Policy/workload-security/2"
	)
	seed := decisionSeed(sample(t))
	a := seed.Current
	a.Records[secrets] = doc{"kind": "Policy", "id": "dynamic-secrets", "version": "2", "specification": doc{"scopes": []any{workload, "Information/employee-record"}}}
	a.Records[security] = doc{"kind": "Policy", "id": "workload-security", "version": "2", "specification": doc{"includes": []any{secrets}}}
	a.logical(workload)["inputs"] = doc{"requirements": []any{security}}
	a.logical(api)["outputs"] = doc{"requirements": []any{doc{"policy": security, "capability": "Capability/order-management", "propagate": true}}}
	if issues := validateLogicalRecords(a); len(issues) != 0 {
		t.Fatal(issues)
	}
	declared := map[string]bool{}
	for _, r := range decisionRules {
		declared[r.Type] = true
	}
	if len(declared) != 7 {
		t.Fatalf("unexpected graph vocabulary %v", declared)
	}
	for _, rel := range []string{"INCLUDES", "DEFINES", "REQUIRES", "PROVIDES", "BINDS_TO", "SPECIALIZES", "SCOPES"} {
		if !declared[rel] {
			t.Errorf("missing %s", rel)
		}
	}
	result := searchDecisionCatalog([]decisionRevision{seed}, nil)
	kinds := map[string]bool{}
	for _, record := range result["records"].([]doc) {
		switch kind := str(record["kind"]); kind {
		case "Component", "Binding":
			if record["parent"] == nil {
				t.Errorf("unowned embedded node %s", record["key"])
			}
		default:
			kinds[kind] = true
		}
	}
	if !reflect.DeepEqual(kinds, map[string]bool{"Platform": true, "Application": true, "Capability": true, "Information": true, "Product": true, "Blueprint": true, "Policy": true, "Contract": true}) {
		t.Fatal("unexpected managed kinds", kinds)
	}
	seen := map[[3]string]int{}
	for _, e := range result["edges"].([]doc) {
		key := [3]string{str(e["from"]), str(e["type"]), str(e["to"])}
		seen[key]++
		if key == [3]string{api, "REQUIRES", security} {
			p := obj(e["properties"])
			if p["field"] != "outputs.requirements" || p["capability"] != "Capability/order-management" || p["propagate"] != true {
				t.Errorf("lost requirement scope %v", e)
			}
		}
	}
	for _, expected := range [][3]string{
		{api, "BINDS_TO", workload}, {"Application/orders", "DEFINES", hosting}, {api, "BINDS_TO", hosting}, {hosting, "BINDS_TO", "Platform/enterprise-compute#kubernetes"},
		{workload, "REQUIRES", security}, {security, "INCLUDES", secrets}, {secrets, "SCOPES", workload}, {secrets, "SCOPES", "Information/employee-record"},
		{api, "REQUIRES", security}, {agreementID(seed.Contract), "SCOPES", "Application/orders"},
		{"Application/transaction#ledger", "BINDS_TO", "Application/transaction#ledger-primary"},
	} {
		if seen[expected] != 1 {
			t.Errorf("want exactly one %v, got %d", expected, seen[expected])
		}
	}
	a.logical(secrets)["includes"] = []any{security}
	if !strings.Contains(strings.Join(validateLogicalRecords(a), " "), "cyclic Policy") {
		t.Error("cyclic policy accepted")
	}
	a.logical(secrets)["includes"] = []any{"Policy/dynamic-secrets/999"}
	if !strings.Contains(strings.Join(validateLogicalRecords(a), " "), "Policy/dynamic-secrets/999") {
		t.Error("unresolved policy pin accepted")
	}
}

func TestDecisionGraphLogicalNeed(t *testing.T) {
	const report = "Application/orders#reporting"
	const ledger = "Application/orders#ledger"
	const scaling = "Capability/read-scaling"
	a := decisionSeed(sample(t)).Current
	need := obj(list(a.logical(report)["requires"])[0])
	need["capabilities"] = []any{scaling}
	var needs, routes int
	for _, edge := range decisionEdges(a) {
		if edge["from"] != report {
			continue
		}
		props := obj(edge["properties"])
		if edge["type"] == "REQUIRES" && edge["to"] == scaling && props["target"] == ledger {
			needs++
		}
		if edge["type"] == "BINDS_TO" && edge["to"] == ledger {
			if props["capabilities"] != nil {
				t.Fatal("duplicated requirement in binding", edge)
			}
			routes++
		}
	}
	if needs != 1 || routes != 1 {
		t.Fatalf("expected one need on the existing route, got %d needs, %d routes", needs, routes)
	}
}

func TestDecisionCatalog(t *testing.T) {
	seed := decisionSeed(sample(t))
	if issues := validateLogicalRecords(seed.Current); len(issues) != 0 {
		t.Fatal(issues)
	}
	history := []decisionRevision{seed}
	result := searchDecisionCatalog(history, nil)
	if !reflect.DeepEqual(result, searchDecisionCatalog(history, nil)) {
		t.Fatal("catalog is not deterministic")
	}
	index := map[string]doc{}
	for _, record := range result["records"].([]doc) {
		index[str(record["key"])] = record
	}
	found := false
	for _, edge := range result["edges"].([]doc) {
		src, dst := index[str(edge["from"])], index[str(edge["to"])]
		if src == nil || dst == nil || !decisionRuleAllows(str(src["kind"]), str(edge["type"]), str(dst["kind"]), str(obj(edge["properties"])["field"])) {
			t.Fatalf("missing record or schema rule for %v", edge)
		}
		if edge["from"] == "Platform/ecommerce" && edge["type"] == "PROVIDES" && edge["to"] == "Capability/order-management" {
			props := obj(edge["properties"])
			evidence := list(props["evidence"])
			if found || props["derived"] != true || len(evidence) != 2 || obj(evidence[0])["component"] != "Application/orders#api" || obj(evidence[1])["component"] != "Application/orders#reporting" {
				t.Fatalf("incomplete or duplicate rollup %v", edge)
			}
			found = true
		}
	}
	if !found {
		t.Fatal("missing Ecommerce rollup")
	}
	filters := url.Values{"q": {"scaling"}, "stream": {"Engineering"}, "bucket": {"Databases"}, "kind": {"Capability"}}
	filtered := searchDecisionCatalog(history, filters)
	records := filtered["records"].([]doc)
	if len(records) != 1 || records[0]["key"] != "Capability/read-scaling" || len(filtered["edges"].([]doc)) == 0 {
		t.Fatalf("read scaling not connected: %v", records)
	}
}

func TestDecisionLogicalReferences(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	report := a.logical("Application/orders#reporting")
	report["consumes"] = []any{doc{"information": "Information/order-record", "via": "#ledger"}}
	check := func(derived bool) {
		t.Helper()
		if issues := validateLogicalRecords(a); len(issues) > 0 {
			t.Fatal(issues)
		}
		count := 0
		for _, edge := range logicalEdges(a) {
			if edge["from"] == "Application/orders#reporting" && edge["type"] == "REQUIRES" && edge["to"] == "Application/orders#ledger" {
				count++
				props := obj(edge["properties"])
				if props["access"] != "read" || (props["derived"] == true) != derived {
					t.Fatal(edge)
				}
			}
		}
		if count != 1 {
			t.Fatalf("expected a single dependency, got %d", count)
		}
	}
	check(false)
	delete(report, "requires")
	check(true)
	report["consumes"] = []any{doc{"information": "Product/amazon-aurora", "via": "#missing"}}
	report["performs"] = []any{doc{"capability": "Capability/order-management", "operations": []any{"missing"}}}
	issues := strings.Join(validateLogicalRecords(a), " ")
	for _, want := range []string{"expected existing Information", "invalid delivery component", "unknown operation"} {
		if !strings.Contains(issues, want) {
			t.Fatalf("missing %q: %s", want, issues)
		}
	}
}

func TestSelectionGraphEvidence(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	// Editing an unrelated field on the publisher cannot reattribute delivery.
	const publisher = "Application/transaction#publisher"
	initial := a.Origins["logical:"+publisher]
	a.Origins["logical:"+publisher] = "Contract/unrelated/2"
	for _, field := range []string{"produces", "consumes"} {
		for _, v := range list(a.logical(publisher)[field]) {
			a.Origins["logical:"+publisher+":"+field+":"+relationID(publisher, field, v)] = initial
		}
	}
	counts := map[string]int{}
	for _, e := range decisionEdges(a) {
		from, rel, props := str(e["from"]), str(e["type"]), obj(e["properties"])
		if from == publisher && (rel == "REQUIRES" || rel == "BINDS_TO") || from == "Application/orders#hosting" && rel == "BINDS_TO" {
			if props["origin"] != initial {
				t.Fatalf("lost agreement evidence %v", e)
			}
			counts[rel]++
		}
		if rel == "BINDS_TO" && (props["capabilities"] != nil || props["information"] != nil) {
			t.Fatalf("unsubstantiated connection %v", e)
		}
	}
	if !reflect.DeepEqual(counts, map[string]int{"REQUIRES": 3, "BINDS_TO": 4}) {
		t.Fatal(counts)
	}
}

func TestDecisionProductionCoverage(t *testing.T) {
	history, err := initialDecisions(sample(t))
	if err != nil {
		t.Fatal(err)
	}
	seed := history[0]
	a := history[len(history)-1].Current
	edges := decisionEdges(a)
	seen := map[string]bool{}
	for _, e := range edges {
		if strings.Contains(str(e["from"]), "#") && e["type"] == "PROVIDES" && obj(e["properties"])["field"] == "produces" {
			seen[str(e["to"])] = true
		}
	}
	for k, r := range a.Records {
		md := obj(r["metadata"])
		switch r["kind"] {
		case "Information":
			if !seen[k] || str(md["classification"]) == "" {
				t.Errorf("%s needs a producer and classification", k)
			}
		case "Capability":
			if str(md["description"]) == "" {
				t.Errorf("missing description on %s", k)
			}
		case "Blueprint":
			if str(md["purpose"]) == "" {
				t.Errorf("missing purpose on %s", k)
			}
		}
	}
	for key, b := range effectiveBindings(a) {
		if b["derived"] == true && str(b["access"]) == "" {
			t.Errorf("unresolved production access %s", key)
		}
	}
	const api = "Application/transaction#api"
	const gateway = "Platform/enterprise-integration#gateway"
	for _, want := range [][4]string{
		{api, "REQUIRES", gateway, "ingress"},
		{api, "BINDS_TO", gateway, "ingress"},
		{"Application/operations#api", "BINDS_TO", "Platform/banking#cache", "read"},
		{"Application/orders#api", "BINDS_TO", "Application/billing#api", "invoke"},
		{"Application/risk#simulation", "BINDS_TO", "Application/risk#profiles", "write"},
		{"Application/risk#api", "BINDS_TO", "Application/risk#profiles", "read"},
		{"Application/workforce#api", "BINDS_TO", "Application/workforce#identity", "provision"},
	} {
		found := 0
		for _, e := range edges {
			if e["from"] != want[0] || e["type"] != want[1] || e["to"] != want[2] {
				continue
			}
			found++
			d := obj(e["properties"])
			if d["access"] != want[3] || d["origin"] != agreementID(seed.Contract) {
				t.Errorf("missing access or origin %v", e)
			}
		}
		if found != 1 {
			t.Errorf("expected one %v, found %d", want, found)
		}
	}
	for _, e := range edges {
		if e["type"] == "BINDS_TO" && e["from"] == gateway && e["to"] == api {
			t.Error("inverted gateway traffic")
		}
	}
	// An architectural dependency alone cannot establish traffic direction.
	req := obj(list(a.logical(api)["requires"])[0])
	delete(req, "access")
	for _, e := range decisionEdges(a) {
		if e["type"] == "BINDS_TO" && e["to"] == gateway && obj(e["properties"])["access"] != nil {
			t.Error("invented gateway access")
		}
	}
	req["access"] = "ingress"
	delete(req, "capabilities")
	if !strings.Contains(strings.Join(validateSelection(a), " "), "ingress requires") {
		t.Error("ingress without a gateway requirement")
	}
}

func TestDecisionOfferingVisibility(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	const bill = "Application/billing#api"
	offers := map[string]string{}
	for _, e := range decisionEdges(a) {
		if e["from"] == bill && e["type"] == "PROVIDES" {
			offers[str(e["to"])] = str(obj(e["properties"])["visibility"])
		}
	}
	if offers["Information/payment-decision"] != "enterprise" || offers["Capability/payment-processing"] != "enterprise" || offers["Information/invoice"] != "private" {
		t.Fatalf("visibility must follow the provider declaration: %v", offers)
	}
	obj(list(a.logical(bill)["performs"])[0])["visibility"] = "private"
	if !strings.Contains(strings.Join(validateSelection(a), " "), "requires Capability/payment-processing unavailable") {
		t.Fatal("private Payment Processing cannot satisfy Orders")
	}
	obj(list(a.logical(bill)["requires"])[0])["visibility"] = "enterprise"
	if !strings.Contains(strings.Join(validateLogicalRecords(a), " "), "visibility belongs") {
		t.Fatal("consumer cannot set visibility")
	}
}
