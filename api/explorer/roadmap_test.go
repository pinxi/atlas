package main

import (
	"bytes"
	"slices"
	"testing"
)

func TestPlatformPlanSettings(t *testing.T) {
	c := sample(t)
	for _, tc := range []struct {
		platform, app, component, field string
		before, after                   float64
	}{
		{"risk", "risk-engine", "engine", "memoryRequestGiB", 256, 512},
		{"erp", "workforce", "staging", "retentionDays", 30, 1},
		{"erp", "workforce", "identity", "sessionMinutes", 480, 60},
	} {
		for contract, states := range map[string][]string{tc.platform: {"p1", "p2"}, tc.app: {"S1", "S2"}} {
			e := c["Contract/"+contract+"/1.0.0"]
			for i, state := range states {
				s := contractState(e, state, "")
				var got float64
				for _, v := range list(s["implementations"]) {
					r := obj(v)
					if r["id"] == tc.component {
						got = number(obj(r["configuration"])[tc.field])
					}
				}
				if want := []float64{tc.before, tc.after}[i]; got != want {
					t.Errorf("%s %s %s = %v, want %v", contract, state, tc.field, got, want)
				}
			}
		}
	}
}

func TestBankingRoadmap(t *testing.T) {
	c := sample(t)
	platform := c["Platform/banking/1.0.0"]
	items := c.roadmap(platform)
	if len(items) != 6 {
		t.Fatalf("expected six comparisons, got %d", len(items))
	}
	if !bytes.Equal(raw(items), raw(c.roadmap(platform))) {
		t.Fatal("unstable projection")
	}
	expected := map[string]string{
		"banking:2.0.0:p2:p3":         "incorporates",
		"banking:2.0.0:p3:p4":         "related",
		"transaction:2.0.0:S2:S3":     "incorporated",
		"banking-msk:2.0.0:p3:target": "related",
	}
	for _, item := range items {
		id := str(item["id"])
		links := item["overlaps"].([]doc)
		if id == "banking-gateway:1.0.0:p3:target" && len(links) == 0 {
			continue
		}
		if id == "banking:2.0.0:p3:p4" || id == "settlement-subscription:0.1.0:p3:cutover" {
			if !slices.ContainsFunc(links, func(l doc) bool { return l["classification"] == "equivalent" }) {
				t.Fatal("missing equivalent settlement agreement", links)
			}
			continue
		}
		if id == "banking-msk:2.0.0:p3:target" && len(links) == 2 && links[0]["classification"] == "related" && links[1]["classification"] == "related" {
			continue
		}
		if len(links) != 1 || links[0]["classification"] != expected[id] {
			t.Fatalf("unexpected overlap in %s: %v", id, links)
		}
		if id != "banking:2.0.0:p2:p3" {
			continue
		}
		if !slices.Equal(item["revisions"].([]string), []string{"banking/2.0.0"}) {
			t.Fatal(item["revisions"])
		}
		groups := item["changes"].([]doc)
		if len(groups) != 4 {
			t.Fatalf("unexpected constituents: %v", groups)
		}
		origins := map[string]string{"recovery-implementations": "local", "recovery-bindings": "local", "recovery-replication": "local", "incorporated-transaction": "incorporated"}
		for _, g := range groups {
			if origins[str(g["id"])] != g["origin"] {
				t.Fatal(g)
			}
			if g["origin"] == "incorporated" && (g["contract"] != "transaction/2.0.0" || g["from"] != "S2" || g["to"] != "S3" || !slices.Contains(g["fields"].([]string), "implementations[Application/transaction#db].blueprint") || !slices.Contains(g["fields"].([]string), "implementations[Application/transaction#db].configuration.readers")) {
				t.Fatal(g)
			}
		}
	}
	if len(c.roadmap(c["Platform/ecommerce/1.1.0"])) == 0 {
		t.Fatal("legacy states missing")
	}
}
func TestRoadmapIndependentTransitions(t *testing.T) {
	c := sample(t)
	other := *c["Contract/transaction/2.0.0"]
	other.ID = "independent"
	other.Specification = copyState(other.Specification)
	c[other.Key()] = &other
	platform := c["Platform/banking/1.0.0"]
	check := func(class string) {
		t.Helper()
		for _, s := range c.roadmap(platform) {
			if s["contract"] != "independent/2.0.0" {
				continue
			}
			for _, o := range s["overlaps"].([]doc) {
				if o["contract"] == "transaction/2.0.0" && o["classification"] == class {
					return
				}
			}
			t.Fatal(s)
		}
		t.Fatal("new contract missing")
	}
	check("equivalent")
	for _, v := range list(contractState(&other, "S3", "")["implementations"]) {
		if r := obj(v); r["id"] == "transaction-db" {
			obj(r["configuration"])["readers"] = float64(3)
		}
	}
	check("conflicting")
}

func TestRoadmapSequentialChanges(t *testing.T) {
	change := func(a, b int) doc {
		return doc{"changes": []doc{}, "differences": map[string]doc{"implementations[ledger].readers": {"before": a, "after": b}}}
	}
	if overlapKind(change(1, 2), change(2, 3)) != "related" || overlapKind(change(1, 2), change(1, 3)) != "conflicting" {
		t.Fatal("only divergent plans from the same value should conflict")
	}
}

func TestBankingStateLineage(t *testing.T) {
	c := sample(t)
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	const id = "Contract/banking/1.0.0#p3"
	want := map[string]string{
		"Contract/banking/1.0.0#p2":     "DERIVED_FROM",
		"Contract/transaction/1.0.0#S3": "INCLUDES",
		"Contract/operations/1.0.0#S1":  "INCLUDES",
		"Contract/regulatory/1.0.0#S1":  "INCLUDES",
		"Contract/settlement/1.0.0#S1":  "INCLUDES",
	}
	for _, edge := range p.edges {
		if edge.From != id || p.nodes[edge.To]["kind"] != "ArchitectureState" {
			continue
		}
		if edge.Relationship != want[edge.To] || edge.Properties["scope"] != id {
			t.Fatal(edge)
		}
		delete(want, edge.To)
	}
	if len(want) > 0 {
		t.Fatal(want)
	}
}

func TestContractCatalog(t *testing.T) {
	c := sample(t)
	names := map[string]string{}
	revisions := 0
	for _, e := range c {
		if e.Kind != "Contract" {
			continue
		}
		if ref := str(e.Lifecycle["supersededBy"]); ref != "" {
			if c[ref] == nil || c[ref].Lifecycle["supersededBy"] != nil {
				t.Fatal("missing active replacement", ref)
			}
			continue
		}
		if prior := names[e.ID]; prior != "" && prior != e.Name {
			t.Fatal("inconsistent Contract names", prior, e.Name)
		}
		names[e.ID] = e.Name
		revisions++
	}
	if len(names) != 22 || revisions != 27 {
		t.Fatal(names, revisions)
	}
	expected := map[string]string{
		"banking:2.0.0:p2:p3":         "Modernize Transaction Ledger and introduce recovery",
		"banking:2.0.0:p3:p4":         "Change Settlement consumer group",
		"banking-msk:2.0.0:p3:target": "Increase Transaction Completed partitions from 12 to 24",
		"ecommerce:1.0.0:p1:p2":       "Migrate storefront and introduce Order Exports",
		"ecommerce:1.0.0:p2:p3":       "Integrate Orders and Billing",
		"ecommerce:1.0.0:p3:p4":       "Scale Order Ledger reads",
		"ecommerce:1.0.0:p3:p5":       "Increase Orders API capacity",
	}
	for _, pin := range []string{"Platform/banking/1.0.0", "Platform/ecommerce/1.1.0"} {
		for _, s := range c.roadmap(c[pin]) {
			if c["Contract/"+str(s["contract"])].Lifecycle["supersededBy"] != nil {
				t.Fatal(s["id"])
			}
			id := str(s["id"])
			if title, ok := expected[id]; ok {
				if title != s["title"] {
					t.Fatal(id, s["title"])
				}
				delete(expected, id)
			}
		}
	}
	if len(expected) > 0 {
		t.Fatal(expected)
	}
}

func TestEffectiveDecisionCoverage(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	view, err := c.effective(e.Key())
	if err != nil {
		t.Fatal(err)
	}
	v := &Entity{Specification: view.Specification}
	fields := stateComparison(e, contractState(v, "p2", ""), contractState(v, "p3", ""))["changes"].([]doc)
	groups := c.scenario(e, "p2", "p3")["changes"].([]doc)
	owners := map[string]string{}
	for _, g := range groups {
		for _, f := range g["fields"].([]string) {
			if owners[f] != "" {
				t.Fatal("duplicate", f)
			}
			owners[f] = str(g["id"])
		}
	}
	for _, f := range fields {
		key := str(f["field"])
		if owners[key] == "" {
			t.Fatal("unassigned", key)
		}
	}
	if owners["connectivity[Application/transaction#api@recovery → Application/transaction#db@recovery]"] != "recovery-bindings" {
		t.Fatal(owners)
	}
}

func TestDirectExchangeOnlyChange(t *testing.T) {
	c := sample(t)
	e := c["Contract/ecommerce/1.0.0"]
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	scope := e.Key() + "#p3"
	edges := c.relationships(e.Key(), p.edges, scope)
	if !slices.ContainsFunc(edges, func(x Edge) bool {
		return x.From == "Application/billing/1.0.0#api" && x.Relationship == "CONSUMES" && x.To == "InformationObject/order-created/1.0.0" && x.Properties["scope"] == scope
	}) {
		t.Fatal("missing scoped exchange")
	}
	after := contractState(e, "p3", "")
	before := copyState(after)
	delete(before, "direct")
	changes := stateComparison(e, before, after)["changes"].([]doc)
	const key = "direct[Application/billing#api CONSUMES InformationObject/order-created/1.0.0]"
	if len(changes) != 1 || changes[0]["field"] != key {
		t.Fatal(changes)
	}
	owners := map[string]string{}
	for _, g := range c.scenario(e, "p2", "p3")["changes"].([]doc) {
		for _, f := range g["fields"].([]string) {
			owners[f] = str(g["origin"])
		}
	}
	if owners[key] != "local" || owners["direct[Application/orders#batch CONSUMES InformationObject/record/3.1.0]"] != "incorporated" {
		t.Fatal(owners)
	}
}
