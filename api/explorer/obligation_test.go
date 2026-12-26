package main

import (
	"bytes"
	"slices"
	"testing"
)

func TestLedgerObligation(t *testing.T) {
	for _, tc := range []struct {
		test, contract string
		index          int
		mutate         func(doc)
	}{
		{"writer absent", "transaction", 0, func(s doc) { s["bindings"] = list(s["bindings"])[1:] }},
		{"write to reader", "transaction", 0, func(s doc) { obj(list(s["bindings"])[0])["output"] = "reader" }},
		{"group on database", "transaction", 0, func(s doc) { obj(list(s["bindings"])[0])["properties"] = doc{"consumerGroup": "bad"} }},
		{"recovery only", "transaction", 0, func(s doc) { obj(list(obj(list(s["implementations"])[0])["specifies"])[0])["role"] = "recovery" }},
		{"missing group", "banking", 0, func(s doc) {
			for _, v := range list(s["bindings"]) {
				if obj(v)["input"] == "subscribeEvents" {
					delete(obj(v), "properties")
				}
			}
		}},
		{"managed writer", "banking", 1, func(s doc) { obj(list(s["bindings"])[0])["output"] = "replicationEndpoint" }},
		{"missing promotion", "banking", 1, func(s doc) { delete(obj(list(s["bindings"])[0]), "properties") }},
		{"ambiguous read", "transaction", 0, func(s doc) { delete(obj(list(s["bindings"])[1]), "output") }},
	} {
		t.Run(tc.test, func(t *testing.T) {
			c := sample(t)
			e := c["Contract/"+tc.contract+"/2.0.0"]
			tc.mutate(obj(list(e.Specification["declarations"])[tc.index]))
			if err := c.resolveComposition(e); err == nil {
				if err := c.projectRecord(e, &projection{nodes: map[string]doc{}}); err == nil {
					t.Fatal("accepted invalid state")
				}
			}
		})
	}
}
func TestLedgerInference(t *testing.T) {
	c := sample(t)
	e := c["Contract/transaction/2.0.0"]
	delete(obj(list(obj(list(e.Specification["declarations"])[0])["bindings"])[0]), "output")
	before := raw(authored(e.Specification))
	if err := c.resolveComposition(e); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(before, raw(authored(e.Specification))) {
		t.Fatal("mutated authored contract")
	}
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	for src, op := range map[string]string{"api": "write", "publisher": "read"} {
		if !slices.ContainsFunc(p.edges, func(e Edge) bool {
			return e.Relationship == "REQUIRES" && e.From == "Application/transaction/1.1.0#"+src && e.To == "Application/transaction/1.1.0#db" && e.Properties["operation"] == op
		}) {
			t.Fatal(src)
		}
	}
	if obj(list(contractState(e, "S2", "")["bindings"])[0])["output"] != "writer" {
		t.Fatal("writer not inferred")
	}
}
