package main

import (
	"slices"
	"testing"
)

func TestImplementationImpact(t *testing.T) {
	c := sample(t)
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		provider, subject string
		risk, erp         bool
	}{
		{"enterprise-compute", "hosting", true, true},
		{"enterprise-compute", "batch", true, false},
		{"enterprise-compute", "application", false, true},
	} {
		key := "Contract/" + test.provider + "/1.0.0"
		if c[key] == nil {
			t.Fatal(key)
		}
		state := contractState(c[key], "p1", "")
		id := ""
		for _, item := range list(state["implementations"]) {
			if slices.Contains(refs(obj(item)["subjects"]), "Platform/"+test.provider+"#"+test.subject) {
				id = str(obj(item)["id"])
			}
		}
		if id == "" {
			t.Fatal("missing provider for", test.subject)
		}
		paths := implementationImpact(c, p.edges, key, "p1", id)
		for app, want := range map[string]bool{"risk-engine": test.risk, "workforce": test.erp, "orders": false} {
			if slices.ContainsFunc(paths, func(row doc) bool { return row["key"] == "Application/"+app+"/1.0.0" }) != want {
				t.Errorf("%s: expected %s exposure %v, got %v", id, app, want, paths)
			}
		}
	}
}
