package main

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// The old fixture is a test oracle only. Compare the data consumed by existing
// deep links, including the order of interfaces, bindings and workflow steps.
func TestCompatibilityProjection(t *testing.T) {
	c := historicalWorkspace(t)
	w, err := c.workspace()
	if err != nil {
		t.Fatal(err)
	}
	var old, now doc
	if err = json.Unmarshal(seed, &old); err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw(w.Data), &now); err != nil {
		t.Fatal(err)
	}
	pins := obj(now["platformRecords"])
	if pins["ecommerce/p1"] != "Platform/ecommerce/1.0.0" || pins["ecommerce/p2"] != "Platform/ecommerce/1.1.0" {
		t.Fatalf("platform record links lost snapshot pins: %v", pins)
	}
	for k, v := range obj(old["catalog"]) {
		current := obj(obj(now["catalog"])[k])
		if len(obj(current["definition"])) == 0 || len(obj(current["effective"])) == 0 {
			t.Fatalf("definitions for %s missing", k)
		}
		for _, key := range []string{"digest", "provider", "hosting", "bucket", "capability", "stream", "current"} {
			delete(obj(current["metadata"]), key)
		}
		if k == "scaled" {
			obj(obj(v)["metadata"])["lifecycle"] = "Archived"
			obj(obj(v)["metadata"])["guidance"] = "Use Regional HA with the reader count set on the Contract."
		}
		if current["id"] == "" {
			t.Fatal("missing Blueprint id")
		}
		delete(current, "record")
		delete(current, "id")
		if strings.HasPrefix(str(current["name"]), "Private API") {
			delete(obj(current["inputs"]), "broker")
			delete(obj(current["inputs"]), "payment")
		}
		delete(current, "definition")
		delete(current, "definitionYaml")
		delete(current, "effectiveYaml")
		delete(current, "origins")
		delete(current, "effective")
		for _, r := range list(obj(current["metadata"])["reviews"]) {
			delete(obj(r), "domain")
			delete(obj(r), "specificationDigest")
		}
		if k == "ha" {
			obj(v)["inputs"] = doc{}
			obj(v)["outputs"] = []any{"writer", "reader", "replicationEndpoint"}
		}
		if !reflect.DeepEqual(v, current) {
			t.Fatalf("%s: expected %s, got %s", k, raw(v), raw(current))
		}
	}
	for _, group := range []string{"snapshots", "services", "platforms", "defaults"} {
		for k, v := range obj(old[group]) {
			current := obj(now[group])[k]
			delete(obj(current), "record")
			// The S4 reader count is now an implementation setting on Regional HA.
			for _, item := range list(obj(v)["parts"]) {
				if obj(item)["bp"] == "scaled" {
					obj(item)["bp"] = "regional"
				}
			}
			// Legacy links embedded a formatted protocol after the four binding fields.
			for i, row := range list(obj(v)["links"]) {
				list(obj(v)["links"])[i] = list(row)[:4]
			}
			if !reflect.DeepEqual(v, current) {
				t.Fatalf("%s/%s: expected %s, got %s", group, k, raw(v), raw(current))
			}
		}
	}
	base := fixture(t)
	if err = base.resolveActivities(); err != nil {
		t.Fatal(err)
	}
	for k, want := range base.Activities {
		got := w.Activities[k]
		// Inheritance appends new workflows after retained ones. Compare by
		// identity while preserving step and transition order within each workflow.
		for _, activity := range []*activity{want, got} {
			slices.SortFunc(activity.Workflows, func(a, b workflow) int { return strings.Compare(a.ID, b.ID) })
			slices.SortFunc(activity.Information, func(a, b information) int { return strings.Compare(a.ID, b.ID) })
		}
		if !reflect.DeepEqual(want, got) {
			t.Fatalf("%s: expected %+v, got %+v", k, want, got)
		}
	}
	for _, s := range base.Scopes {
		if !slices.ContainsFunc(w.Scopes, func(x scope) bool { return reflect.DeepEqual(s, x) }) {
			t.Errorf("scope mismatch %+v", s)
		}
	}
	for key := range c {
		if strings.HasPrefix(key, "Product/amazon-ec2-auto-scaling/") {
			delete(c, key)
		}
	}
	if _, err = c.workspace(); err == nil {
		t.Fatal("accepted a missing Product")
	}
}

func TestWorkspaceInformationBindingScope(t *testing.T) {
	c := historicalWorkspace(t)
	state := contractState(c["Contract/orders/1.0.0"], "S3", "")
	state["bindings"] = append(list(state["bindings"]), doc{"from": "InformationObject/record/3.1.0", "to": "orders-api", "properties": doc{"role": "authoritative"}})
	w, err := c.workspace()
	if err != nil {
		t.Fatal(err)
	}
	for key, want := range map[string]string{"orders/S2": "db", "orders/S3": "api", "orders/S4": "db"} {
		if !slices.ContainsFunc(w.Activities[key].Information, func(item information) bool { return item.ID == "record" && item.Binding == want }) {
			t.Errorf("Order Record was not bound to %s in %s", want, key)
		}
	}
}

func TestSharedInformationBindingScope(t *testing.T) {
	c := historicalWorkspace(t)
	for _, r := range list(obj(list(c["Contract/banking/1.0.0"].Specification["states"])[2])["representations"]) {
		b := obj(r)
		if str(b["object"]) == "InformationObject/transaction-completed/2.0.0" {
			b["implementation"] = "cache"
		}
	}
	w, err := c.workspace()
	if err != nil {
		t.Fatal(err)
	}
	bindings := w.Data["sharedInformationBindings"].(map[string]map[string]string)
	if bindings["banking/p3"]["transaction-completed"] != "Shared MSK" || bindings["banking/p4"]["transaction-completed"] != "Shared cache" {
		t.Fatal(bindings)
	}
	for _, item := range w.Activities["settlement/S1"].Information {
		if item.ID == "transaction-completed" && item.Binding != "" {
			t.Fatal("leaked shared binding", item)
		}
	}
}

func TestWorkspaceConnectivity(t *testing.T) {
	c := historicalWorkspace(t)
	p3 := contractState(c["Contract/banking/1.0.0"], "p3", "")
	for _, item := range list(p3["implementations"]) {
		if obj(item)["id"] == "msk" {
			obj(obj(item)["configuration"])["port"] = float64(9099)
		}
	}
	w, err := c.workspace()
	if err != nil {
		t.Fatal(err)
	}
	paths := obj(w.Data["connections"])
	for id, want := range map[string]int{"banking/p2": 8, "banking/p3": 9, "operations/S1": 0} {
		if got := len(paths[id].([]doc)); got != want {
			t.Fatalf("%s: %d connections, want %d", id, got, want)
		}
	}
	for id, port := range map[string]float64{"banking/p2": 9098, "banking/p3": 9099} {
		count := 0
		for _, path := range paths[id].([]doc) {
			if path["to"] == "msk" {
				if path["port"] != port || path["authentication"] != "IAM" || path["encryption"] != "TLS" || path["source"] == "" {
					t.Fatalf("%s lost path details: %v", id, path)
				}
				count++
			}
		}
		if count != 2 {
			t.Fatal(id, count)
		}
	}
	if len(w.Apps["operations/S1"].Links) != 1 {
		t.Fatal("binding missing")
	}
}

func TestCanvasSelectedImplementation(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	s := contractState(e, "p2", "")
	for _, v := range list(s["implementations"]) {
		if r := obj(v); r["id"] == "transaction-topic" {
			r["id"] = "renamed-stream"
			r["name"] = "Renamed Stream"
			obj(r["configuration"])["topic"] = "updated-transactions"
		}
	}
	for _, group := range []string{"bindings", "representations", "connectivity"} {
		for _, v := range list(s[group]) {
			for _, field := range []string{"from", "to", "implementation"} {
				if obj(v)[field] == "transaction-topic" {
					obj(v)[field] = "renamed-stream"
				}
			}
		}
	}
	w, err := c.workspace()
	if err != nil {
		t.Fatal(err)
	}
	items := obj(w.Data["stateItems"])
	read := func(pin string) doc { return obj(obj(items["banking/"+pin])["msk"]) }
	p2, p3 := read("p2"), read("p3")
	if p2["implementation"] != "renamed-stream" || p2["name"] != "Renamed Stream" || !strings.Contains(str(p2["effectiveYaml"]), "updated-transactions") ||
		!strings.Contains(str(p2["effectiveYaml"]), "Contract/enterprise-messaging/1.0.0#p1") || p3["implementation"] != "transaction-topic" ||
		strings.Contains(str(p3["effectiveYaml"]), "updated-transactions") {
		t.Fatal(p2, p3)
	}
}

func TestWorkspaceCombinedContract(t *testing.T) {
	c := historicalWorkspace(t)
	a, b := c["Contract/operations/1.0.0"], c["Contract/regulatory/1.0.0"]
	delete(c, a.Key())
	delete(c, b.Key())
	a.ID = "combined"
	c[a.Key()] = a
	s, r := contractState(a, "S1", ""), contractState(b, "S1", "")
	for _, field := range []string{"applications", "implementations", "bindings", "representations"} {
		s[field] = append(list(s[field]), list(r[field])...)
	}
	for _, x := range obj(c["Contract/banking/1.0.0"].Specification["selections"]) {
		delete(obj(x), "operations")
		delete(obj(x), "regulatory")
		obj(x)["combined"] = a.Key() + "#S1"
	}
	w, err := c.workspace()
	if err != nil {
		t.Fatal(err)
	}
	for _, app := range []string{"operations", "regulatory"} {
		alias := app + "/S1"
		if len(w.Apps[alias].Parts) != 2 || obj(obj(w.Data["contractStates"])[alias])["contract"] != a.Key() {
			t.Fatalf("wrong pin: %s %+v", alias, w.Apps[alias])
		}
	}
}

func historicalWorkspace(t *testing.T) Catalog {
	c := sample(t)
	for _, key := range []string{"Platform/banking", "Application/settlement", "Contract/banking", "Contract/settlement", "Contract/transaction"} {
		c[key+"/2.0.0"].Lifecycle["current"] = false
		c[key+"/1.0.0"].Lifecycle["current"] = true
	}
	return c
}
