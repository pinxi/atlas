package main

import (
	"slices"
	"testing"
)

func TestAlignmentRolesArePerTarget(t *testing.T) {
	const pin = "Application/sample/1.0.0"
	const a = "InformationObject/a/1.0.0"
	const b = "InformationObject/b/1.0.0"
	component := func(id, ref string) doc {
		return doc{"id": id, "information": []any{doc{"object": ref, "role": "authoritative"}}}
	}
	c := Catalog{pin: {Kind: "Application", ID: "sample", Version: "1.0.0", Specification: doc{"components": []any{component("a", a), component("b", b)}}}}
	primary := doc{"target": "Application/sample#a"}
	secondary := doc{"target": "Application/sample#b", "role": "recovery"}
	shared := doc{"id": "shared", "specifies": []any{primary, secondary}}
	d := doc{"applications": []any{pin}, "implementations": []any{shared, doc{"id": "other", "specifies": []any{doc{"target": "Application/sample#b"}}}},
		"bindings": []any{doc{"from": "shared", "to": "other", "input": "replicationSource", "properties": doc{"includes": []any{b}}}}}
	s, err := normalizedDeclaration(d, "sample")
	if err != nil {
		t.Fatal(err)
	}
	if err = c.resolveInformation(s, doc{}); err != nil {
		t.Fatal(err)
	}
	rows := list(s["representations"])
	if len(rows) != 3 || shared["subjects"] != nil || primary["role"] != nil {
		t.Fatalf("unexpected locations or mutated declaration: %v", rows)
	}
	for _, expected := range []struct{ ref, id, role string }{{a, "shared", "authoritative"}, {b, "other", "authoritative"}, {b, "shared", "recovery"}} {
		if !slices.ContainsFunc(rows, func(v any) bool {
			r := obj(v)
			return r["object"] == expected.ref && r["implementation"] == expected.id && r["role"] == expected.role
		}) {
			t.Fatalf("missing %+v in %v", expected, rows)
		}
	}
	for _, bad := range []doc{primary, {"target": "Application/sample#b", "role": "invalid"}} {
		shared["specifies"] = []any{primary, bad}
		if _, err := normalizedDeclaration(d, "sample"); err == nil {
			t.Fatalf("accepted %v", bad)
		}
	}
}

func TestBankingAlignmentProjection(t *testing.T) {
	p, err := sample(t).projection()
	if err != nil {
		t.Fatal(err)
	}
	const state = "Contract/banking/2.0.0#p3"
	for _, e := range []struct{ source, rel, target, role string }{
		{state, "REQUIRES", "Contract/enterprise-messaging/1.0.0#p1", ""},
		{state + "/transaction-db-recovery", "SPECIFIES", "Application/transaction/1.1.0#db", "recovery"},
	} {
		if !slices.ContainsFunc(p.edges, func(v Edge) bool {
			return v.From == e.source && v.To == e.target && v.Relationship == e.rel && (e.role == "" || v.Properties["role"] == e.role)
		}) {
			t.Errorf("missing %+v", e)
		}
	}
}
