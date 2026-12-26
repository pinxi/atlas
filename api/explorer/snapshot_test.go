package main

import (
	"slices"
	"testing"
)

func TestOrdersStateProjection(t *testing.T) {
	c := sample(t)
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	key := "Contract/orders/1.1.0"
	check := func(state, source, verb, target, property, value string) {
		t.Helper()
		if !slices.ContainsFunc(p.edges, func(e Edge) bool {
			return e.From == source && e.Relationship == verb && e.To == target && e.Properties["scope"] == state && (property == "" || e.Properties[property] == value)
		}) {
			t.Fatalf("missing %s %s %s in %s with %s=%s", source, verb, target, state, property, value)
		}
	}
	for _, row := range []struct{ id, version, bp, port string }{{"S1", "1.0.0", "on-premises-api/2.1.0", "writer"}, {"S2", "1.1.0", "private-api/1.0.0", "writer"}, {"S3", "1.1.0", "private-api/1.0.0", "reader"}, {"S4", "1.1.0", "private-api/1.0.0", "reader"}, {"S5", "1.1.0", "private-api/1.1.0", "reader"}} {
		state := key + "#" + row.id
		check(state, state+"/orders-api", "REQUIRES", "Blueprint/"+row.bp, "", "")
		check(state, state+"/orders-batch", "BINDS_TO", state+"/orders-db", "output", row.port)
		check(state, "InformationObject/record/3.1.0", "BINDS_TO", state+"/orders-db", "role", "authoritative")
		check(state, "Application/orders/"+row.version+"#api", "PERFORMS", "Workflow/place-order/1.0.0#persist", "", "")
	}
	// A proposed platform state can adopt a new revision for Orders independently.
	state := "Contract/ecommerce/1.0.0#p5"
	check(state, state+"/billing-api", "REQUIRES", "Blueprint/private-api/1.0.0", "", "")
	check(state, state+"/orders-api", "REQUIRES", "Blueprint/private-api/1.1.0", "", "")
}

func TestPartialScope(t *testing.T) {
	c := sample(t)
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	k := "Contract/orders-data-modernization/1.0.0"
	q := dataSearch{Scope: searchScope{Type: "contract", Contract: k, States: []string{"target"}}}
	result, err := q.search(c, p.nodes, p.edges)
	if err != nil {
		t.Fatal(err)
	}
	if result.Nodes["Application/orders/1.1.0#api"] == nil || result.Nodes[k+"#target/orders-db"] == nil {
		t.Fatal("missing external or selected endpoint")
	}
	for _, id := range []string{k + "#baseline", "Application/orders/1.1.0#web", "Blueprint/private-api/1.0.0", "Blueprint/enterprise-oracle/4.3.0"} {
		if result.Nodes[id] != nil {
			t.Fatalf("included unselected %s", id)
		}
	}
}

func TestSelectionAndPortErrors(t *testing.T) {
	for name, change := range map[string]func(doc){
		"missing subject":  func(s doc) { obj(list(s["implementations"])[0])["subjects"] = []any{"Application/orders#absent"} },
		"missing coverage": func(s doc) { s["implementations"] = list(s["implementations"])[1:] },
		"detail overlap": func(s doc) {
			obj(list(s["implementations"])[0])["subjects"] = []any{"Application/orders#subsystem/application"}
		},
		"duplicate id":       func(s doc) { r := list(s["implementations"]); s["implementations"] = append(r, r[0]) },
		"abstract Blueprint": func(s doc) { obj(list(s["implementations"])[0])["blueprint"] = "Blueprint/compute/1.0.0" },
		"conflicting pin":    func(s doc) { s["applications"] = []any{"Application/orders/1.0.0", "Application/orders/1.1.0"} },
		"wrong ledger": func(s doc) {
			s["bindings"] = append(list(s["bindings"]), doc{"from": "InformationObject/record/3.1.0", "to": "orders-api", "properties": doc{"role": "authoritative"}})
		},
		"duplicate information exception": func(s doc) {
			for _, v := range list(s["bindings"]) {
				if informationBinding(obj(v)) {
					s["bindings"] = append(list(s["bindings"]), v)
					return
				}
			}
			t.Fatal("no information exception")
		},
		"duplicate binding": func(s doc) { b := list(s["bindings"]); s["bindings"] = append(b, b[0]) },
		"wrong kind":        func(s doc) { b := obj(list(s["bindings"])[1]); b["to"] = "orders-bucket"; b["output"] = "bucketArn" },
		"bad port":          func(s doc) { obj(list(s["connectivity"])[0])["port"] = 65536 },
		"cross state":       func(s doc) { obj(list(s["bindings"])[0])["to"] = "S4/orders-api" },
		"orphan": func(s doc) {
			s["implementations"] = append(list(s["implementations"]), doc{"id": "orphan", "blueprint": "Blueprint/private-api/1.0.0"})
		},
		"wrong capability": func(s doc) { b := obj(list(s["bindings"])[1]); b["to"] = "orders-web"; b["output"] = "endpoint" },
	} {
		t.Run(name, func(t *testing.T) {
			c := sample(t)
			state := contractState(c["Contract/orders/1.1.0"], "S3", "")
			change(state)
			if _, err := c.projection(); err == nil {
				t.Fatal("invalid state passed")
			}
		})
	}
}

func TestScopedEvidence(t *testing.T) {
	c := sample(t)
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	const scope = "Contract/ecommerce/1.0.0#p3"
	const object = "InformationObject/record/3.1.0"
	edges := c.relationships(object, p.edges, scope)
	for _, key := range []string{"Platform/ecommerce/1.1.0", "Application/orders/1.1.0", "Application/orders/1.1.0#subsystem/application", "Application/orders/1.1.0#api"} {
		if !slices.ContainsFunc(edges, func(e Edge) bool {
			return e.From == key && e.Relationship == "PRODUCES" && e.To == object && e.Properties["evidence"] == "Workflow/place-order/2.1.0#persist" && e.Properties["scope"] == scope
		}) {
			t.Errorf("missing evidence for %s", key)
		}
	}
	for _, edge := range edges {
		if edge.Properties["scope"] != nil && edge.Properties["scope"] != scope {
			t.Fatalf("leaked state: %v", edge)
		}
	}
}
