package main

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
)

func fixtureModel(t *testing.T) (Catalog, *model) {
	t.Helper()
	c := demoCatalog(t)
	for _, fixture := range [][]byte{versions, platforms, banking, bankPlatform} {
		var docs []Doc
		if err := json.Unmarshal(fixture, &docs); err != nil {
			t.Fatal(err)
		}
		for _, d := range docs {
			c[str(d["id"])] = d
			for key := range object(d["nodes"]) {
				r := resource(d, key)
				c[str(r["id"])] = r
			}
		}
	}
	m, err := buildModel(c)
	if err != nil {
		t.Fatal(err)
	}
	return c, m
}

func TestRelationshipContract(t *testing.T) {
	_, m := fixtureModel(t)
	kinds := map[string]bool{}
	for _, e := range m.links {
		kinds[e.Type] = true
	}
	if len(kinds) != 15 || len(vocabulary) != 15 {
		t.Fatalf("relationship coverage %v", kinds)
	}
	for _, s := range m.contexts {
		for _, key := range s.Edges {
			e := m.links[key]
			if !slices.Contains(s.Nodes, e.Source) || !slices.Contains(s.Nodes, e.Target) {
				t.Fatal(s.ID, e)
			}
		}
	}
	bad := m.link("application/orders", "PRODUCES", "application/billing", "")
	if m.validate() == nil {
		t.Fatal("accepted invalid endpoint pair")
	}
	delete(m.links, bad)
	m.link("application/billing", "COMPRISES", "identity/Subsystem/orders/app", "")
	if m.validate() == nil {
		t.Fatal("accepted multiple parents")
	}
	if checkParents(map[string]string{"a": "b", "b": "a"}) == nil {
		t.Fatal("accepted structural cycle")
	}
}

func TestPinnedScopesAndImpact(t *testing.T) {
	c, m := fixtureModel(t)
	for state, want := range map[string]string{"current": "orders/data@1#oracle", "hybrid": "orders/data@1#oracle", "target": "orders/data@2#db", "alternative": "orders/data@3#db"} {
		plan, err := m.plan("orders@" + state)
		if err != nil {
			t.Fatal(err)
		}
		if len(object(object(plan["contract"])["states"])) != 4 {
			t.Fatal("incomplete migration plan")
		}
		targets := []string{}
		for _, e := range plan["edges"].([]Edge) {
			if e.Type == "BINDS_TO" && e.Source == "information/order-record@3.1.0" {
				targets = append(targets, e.Target)
			}
		}
		if !slices.Equal(targets, []string{want}) {
			t.Fatal(state, targets)
		}
	}
	// Removing a service from an effective specialization must remove its impact.
	const pin = "cloud/compute/variant/private-api@1.0.0"
	impact, err := m.impact(c, "terraform/asg@1.0.0", "orders@target")
	if err != nil {
		t.Fatal(err)
	}
	pathExists := func(impact Doc) bool {
		for _, path := range impact["paths"].([][]string) {
			if slices.Contains(path, "orders/app@2#api") && path[len(path)-1] == "business/orders" {
				return true
			}
		}
		return false
	}
	if !pathExists(impact) {
		t.Fatal(impact)
	}
	// Private Worker removes the ALB. It must not be counted as an ALB consumer.
	if c[pin] == nil {
		t.Fatal("missing demo pin")
	}
	impact, err = m.impact(c, "internal/alb@1.0.0", "orders@target")
	if err != nil || !pathExists(impact) {
		t.Fatal(err, impact)
	}
	for _, path := range impact["paths"].([][]string) {
		for _, n := range path {
			if strings.HasPrefix(n, "orders/batch") || n == "orders@hybrid" {
				t.Fatal("unrelated impact", path)
			}
		}
	}
}
