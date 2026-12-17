package main

import (
	"encoding/json"
	"net/http/httptest"
	"slices"
	"testing"
)

func TestCatalogRelationshipRegistry(t *testing.T) {
	c := sample(t)
	for _, e := range c {
		seedGovernance(e)
	}
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	res := httptest.NewRecorder()
	dataSchemaAPI(res, httptest.NewRequest("GET", "/api/data-explorer/schema", nil))
	var schema struct{ Rules [][6]string }
	if err := json.Unmarshal(res.Body.Bytes(), &schema); err != nil {
		t.Fatal(err)
	}
	if len(schema.Rules) != len(relationshipRules) {
		t.Fatal("incomplete schema")
	}
	seen := map[[2]string]bool{}
	for i, r := range relationshipRules {
		key := [2]string{r.source, r.verb}
		if seen[key] {
			t.Fatal("ambiguous relationship", key)
		}
		seen[key] = true
		if schema.Rules[i] != [6]string{r.source, r.verb, r.target, r.size.label(), r.field, r.condition} {
			t.Fatal(schema.Rules[i])
		}
	}
	for _, e := range p.edges {
		if !slices.ContainsFunc(schema.Rules, func(row [6]string) bool {
			return row[1] == e.Relationship && accepts(row[0], str(p.nodes[e.From]["kind"]), c[e.From] != nil) && accepts(row[2], str(p.nodes[e.To]["kind"]), c[e.To] != nil)
		}) {
			t.Fatalf("edge outside schema: %+v", e)
		}
	}
	for _, verb := range []string{"PERFORMS", "REVISION_OF", "SPECIFIES", "BINDS_TO", "CONNECTS_TO", "TRANSITIONS_TO"} {
		t.Run(verb, func(t *testing.T) {
			bad := *p
			bad.edges = slices.Clone(p.edges)
			i := slices.IndexFunc(bad.edges, func(e Edge) bool { return e.Relationship == verb })
			if i < 0 {
				t.Fatal("missing fixture")
			}
			switch verb {
			case "PERFORMS":
				bad.edges = slices.Delete(bad.edges, i, i+1)
			case "REVISION_OF", "SPECIFIES":
				bad.edges = append(bad.edges, bad.edges[i])
			default:
				bad.edges[i].To = "Blueprint/private-api/1.0.0"
			}
			if err := c.validateRelationships(&bad); err == nil {
				t.Fatal("accepted invalid topology")
			}
		})
	}
}
