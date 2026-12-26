package main

import (
	"maps"
	"testing"
	"time"
)

func TestBankingDecisionGate(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	view, err := c.effective(e.Key())
	if err != nil {
		t.Fatal(err)
	}
	for i, id := range []string{"p2", "p3"} {
		s := contractState(&Entity{Specification: view.Specification}, id, "")
		for field, count := range map[string]int{"implementations": 12 + 2*i, "bindings": 12 + 2*i, "connectivity": 8 + i, "representations": 5 + i} {
			got := 0
			for _, v := range list(s[field]) {
				if field != "bindings" || obj(v)["input"] != nil {
					got++
				}
			}
			if got != count {
				t.Errorf("%s %s got %d want %d", id, field, got, count)
			}
		}
	}
	r := c.scenario(e, "p2", "p3")
	fields := r["differences"].(map[string]doc)
	seen := map[string]bool{}
	for _, part := range r["changes"].([]doc) {
		for _, field := range part["fields"].([]string) {
			if fields[field] == nil || seen[field] {
				t.Fatal(field)
			}
			seen[field] = true
		}
	}
	if len(seen) != 13 || len(fields) != 13 {
		t.Fatal(seen)
	}
	pins, err := statePins(c, e, contractState(e, "p2", ""), time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := validateUnion(c, pins, pins); err == nil {
		t.Fatal("missing providers accepted")
	}
	for _, id := range []string{"enterprise-integration", "enterprise-messaging"} {
		provider := c["Contract/"+id+"/1.0.0"]
		selection, err := statePins(c, provider, contractState(provider, "p1", ""), time.Now())
		if err != nil {
			t.Fatal(err)
		}
		maps.Copy(pins, selection)
	}
	if _, err := validateUnion(c, pins, pins); err != nil {
		t.Fatal(err)
	}
}
