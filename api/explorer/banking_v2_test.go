package main

import (
	"bytes"
	"strings"
	"testing"
)

func TestBankingV2IndependentAlternatives(t *testing.T) {
	c := sample(t)
	banking := c["Contract/banking/2.0.0"]
	proposal := c["Contract/banking-msk/2.0.0"]
	if !bytes.Equal(raw(comparableState(contractState(banking, "p3", ""))), raw(comparableState(contractState(proposal, "p3", "")))) {
		t.Fatal("topic proposal must use the unmodified P3 agreement")
	}
	for _, tc := range []struct {
		e              *Entity
		target, suffix string
		before, after  any
	}{
		{banking, "p4", ".properties.consumerGroup", "settlement-v1", "settlement-v2"},
		{proposal, "target", "implementations[Platform/banking#transaction-stream].configuration.partitions", float64(12), float64(24)},
	} {
		view, err := c.effective(tc.e.Key())
		if err != nil {
			t.Fatal(err)
		}
		e := &Entity{Specification: view.Specification}
		changes := stateComparison(tc.e, contractState(e, "p3", ""), contractState(e, tc.target, ""))["changes"].([]doc)
		if len(changes) != 1 || !strings.HasSuffix(str(changes[0]["field"]), tc.suffix) || changes[0]["before"] != tc.before || changes[0]["after"] != tc.after {
			t.Fatalf("%s should change only %s, got %v", tc.target, tc.suffix, changes)
		}
	}
}

func TestBankingV2Transition(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	if e == nil {
		t.Fatal("missing revised Banking agreement")
	}
	for _, decl := range list(e.Specification["declarations"]) {
		if obj(decl)["representations"] != nil {
			t.Fatal("physical information locations should be derived")
		}
	}
	inspect := func(id, incorporated string, count int) map[string]doc {
		t.Helper()
		if findings := list(obj(e.Specification["findings"])[id]); len(findings) > 0 {
			t.Fatal(id, findings)
		}
		selection := obj(obj(e.Specification["selections"])[id])
		if len(selection) != 4 || selection["transaction"] != "Contract/transaction/2.0.0#"+incorporated {
			t.Fatal(id, selection)
		}
		state := contractState(e, id, "")
		implementations := map[string]doc{}
		supporting := 0
		for _, v := range list(state["implementations"]) {
			r := obj(v)
			implementations[str(r["id"])] = r
			if len(list(r["subjects"])) == 0 {
				supporting++
			}
		}
		if len(implementations) != count || supporting != 2 {
			t.Fatalf("%s has %d implementations, %d supporting", id, len(implementations), supporting)
		}
		return implementations
	}
	before := inspect("p2", "S2", 12)
	after := inspect("p3", "S3", 14)
	for k, v := range before {
		if k != "transaction-db" && !bytes.Equal(raw(v), raw(after[k])) {
			t.Fatalf("unexpected change to retained implementation %s", k)
		}
	}
	if before["transaction-db"]["blueprint"] != "Blueprint/on-premises-postgresql/1.0.0" ||
		after["transaction-db"]["blueprint"] != "Blueprint/regional-ha/1.1.2" ||
		after["transaction-api-recovery"]["role"] != "recovery" ||
		after["transaction-db-recovery"]["role"] != "recovery" {
		t.Fatal("missing incorporated ledger modernization or recovery pair")
	}
	scenario := c.scenario(e, "p2", "p3")
	if changes, _ := scenario["changes"].([]doc); len(changes) != 4 {
		t.Fatalf("expected four review items, got %d", len(changes))
	}
}
