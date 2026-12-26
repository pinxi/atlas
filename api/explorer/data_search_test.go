package main

import (
	"reflect"
	"slices"
	"testing"
)

func TestDataSearch(t *testing.T) {
	c := sample(t)
	for _, e := range c {
		seedGovernance(e)
	}
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	q := dataSearch{}
	run := func(want int) *searchResult {
		t.Helper()
		result, err := q.search(c, p.nodes, p.edges)
		if err != nil {
			t.Fatal(err)
		}
		if len(result.Matches) != want {
			t.Fatalf("expected %d, got %v", want, result.Matches)
		}
		return result
	}
	if len(run(len(c)).EdgeScopes) > 0 {
		t.Fatal("unscoped searches should not return snapshot memberships")
	}
	q.Entities = entityFilter{Kinds: []string{"Contract"}, Versions: "active"}
	active := run(23)
	ids := map[string]bool{}
	for _, k := range active.Matches {
		ids[c[k].ID] = true
		if active.Nodes[k]["owner"] == "" || active.Nodes[k]["supersededBy"] != nil {
			t.Fatal(k)
		}
	}
	if len(ids) != 22 {
		t.Fatal(ids)
	}
	q.Entities.Versions = "latest"
	if run(23).Nodes["Contract/banking/2.0.0"] == nil {
		t.Fatal("missing replacement")
	}
	for _, kind := range []string{"Identity", "Component", "Subsystem", "ArchitectureState", "Implementation", "WorkflowStep"} {
		var expected []string
		for key, node := range p.nodes {
			if node["kind"] == kind {
				expected = append(expected, key)
			}
		}
		slices.Sort(expected)
		q.Entities = entityFilter{Kinds: []string{kind}}
		if len(expected) == 0 || !slices.Equal(run(len(expected)).Matches, expected) {
			t.Fatalf("incorrect matches for %s", kind)
		}
		q.Entities = entityFilter{Key: expected[0]}
		if run(1).Matches[0] != expected[0] {
			t.Fatalf("incorrect exact match for %s", kind)
		}
	}
	q.Entities = entityFilter{Kinds: []string{"Capability"}, Capability: "Networking"}
	run(3)
	q.HasRelationship = []relationshipFilter{{Direction: "out", Relationship: "INCLUDES", Kind: "Product"}}
	run(0)
	q.HasRelationship = nil
	q.Trace.Steps = []relationshipFilter{{Direction: "in", Relationship: "IMPLEMENTS", Kind: "Blueprint"}, {Direction: "in", Relationship: "REQUIRES", Kind: "Implementation"}}
	reject := false
	q.Trace.AllowNonMatchingIntermediates = &reject
	if len(run(3).Paths) != 0 {
		t.Fatal("non-matching intermediate was traversed")
	}
	q.Trace.AllowNonMatchingIntermediates = nil
	q.Trace.RequirePath = true
	q.Scope = searchScope{Type: "platform", Pins: map[string]string{"ecommerce": "p5", "banking": "p3"}}
	r := run(3)
	if len(r.Paths) == 0 {
		t.Fatal("expected contextual consumer paths")
	}
	if len(r.EdgeScopes) != len(r.Edges) {
		t.Fatal("expected scope evidence per edge")
	}
	for platform, pin := range q.Scope.Pins {
		one := q
		one.Scope.Pins = map[string]string{platform: pin}
		single, err := one.search(c, p.nodes, p.edges)
		if err != nil {
			t.Fatal(err)
		}
		var subset []Edge
		for i, roots := range r.EdgeScopes {
			version := "1.0.0"
			if platform == "banking" {
				version = "2.0.0"
			}
			if slices.Contains(roots, "Contract/"+platform+"/"+version+"#"+pin) {
				subset = append(subset, r.Edges[i])
			}
		}
		if !reflect.DeepEqual(subset, single.Edges) {
			t.Fatalf("edge scope mismatch for %s", platform)
		}
	}
	q = dataSearch{Text: "Private API", Entities: entityFilter{Kinds: []string{"Blueprint"}}}
	run(3)
	q.Entities.Versions = "latest"
	if run(1).Matches[0] != "Blueprint/private-api/1.1.0" {
		t.Fatal("latest")
	}
	q.Entities.Versions = "published"
	run(2)
	q.Entities.Versions = ""
	q.Scope = searchScope{Type: "platform", Pins: map[string]string{"ecommerce": "p3"}}
	run(1)
	q.Scope.Pins["banking"] = "p3"
	run(2)
	q.Scope.Pins["ecommerce"] = "p5"
	run(3)
	q.Scope = searchScope{Type: "contract", Contract: "Contract/orders/1.1.0", States: []string{"S2", "S3", "S4"}}
	run(1)
	q.Scope.States = nil
	run(2)
	q = dataSearch{Scope: searchScope{Type: "platform", Pins: map[string]string{"banking": "p3"}}, Entities: entityFilter{Kinds: []string{"Implementation"}}}
	group := relationshipFilter{Direction: "in", Relationship: "BINDS_TO", Properties: map[string]string{"consumerGroup": "settlement-v2"}}
	q.HasRelationship = []relationshipFilter{group}
	run(0)
	q.Scope.Pins["banking"] = "p4"
	run(1)
	group.Properties["protocol"] = "Kafka TLS"
	run(0)
	q.Scope.Pins["banking"] = "bad"
	if _, err := q.search(c, p.nodes, p.edges); err == nil {
		t.Fatal("invalid scope")
	}
}

func TestCatalogScopedPredicates(t *testing.T) {
	c := sample(t)
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	const root = "Contract/orders/1.1.0#"
	q := dataSearch{Entities: entityFilter{Key: "Blueprint/private-api/1.0.0"}}
	a := relationshipFilter{Direction: "in", Relationship: "REQUIRES", Key: root + "S2/orders-api"}
	b := relationshipFilter{Direction: "in", Relationship: "REQUIRES", Key: root + "S3/orders-api"}
	q.HasRelationship = []relationshipFilter{a, b}
	run := func(n int) *searchResult {
		t.Helper()
		result, err := q.search(c, p.nodes, p.edges)
		if err != nil {
			t.Fatal(err)
		}
		if len(result.Matches) != n {
			t.Fatalf("expected %d matches, got %v", n, result.Matches)
		}
		return result
	}
	run(0)
	q.HasRelationship = []relationshipFilter{a}
	q.Trace.RequirePath = true
	q.Trace.Steps = []relationshipFilter{b}
	run(0)
	q.Trace.Steps = []relationshipFilter{a}
	if r := run(1); len(r.PathScopes) != 1 || !slices.Equal(r.PathScopes[0], []string{root + "S2"}) {
		t.Fatal("missing path scope")
	}
	q.HasRelationship = nil
	q.Entities.Key = a.Key
	q.Trace.Steps = []relationshipFilter{{Direction: "out", Relationship: "REQUIRES"}, b}
	run(0)
}
