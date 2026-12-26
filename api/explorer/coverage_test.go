package main

import (
	"maps"
	"slices"
	"testing"
)

func TestExplicitContractCoverage(t *testing.T) {
	c := sample(t)
	p3 := contractState(c["Contract/banking/2.0.0"], "p3", "")
	const tx = "Application/transaction"
	const ledger = tx + "#db"
	const group = tx + "#subsystem/data"
	const record = "InformationObject/transaction-record"
	for _, tc := range []struct {
		subject string
		want    []string
	}{
		{"Platform/banking", []string{"Platform/banking", "Platform/banking#transaction-stream"}},
		{tx, []string{tx, tx + "#api", tx + "#publisher", ledger, tx + "#subsystem/application", group}},
		{group, []string{group, ledger}},
		{ledger, []string{ledger}},
		{record, []string{record}},
		{"Platform/enterprise-messaging", nil},
	} {
		got, err := c.contractCoverage([]string{tc.subject}, p3)
		slices.Sort(tc.want)
		if err != nil || !slices.Equal(slices.Sorted(maps.Keys(got)), tc.want) {
			t.Errorf("%s: %v %v", tc.subject, got, err)
		}
	}
}
func TestLedgerSubjectProjection(t *testing.T) {
	c := sample(t)
	e := c["Contract/transaction/2.0.0"]
	const ledger = "Application/transaction#db"
	e.Specification["specifies"] = []any{ledger}
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	for src, rel := range map[string]string{e.Key(): "SPECIFIES", "Application/transaction/1.1.0#db": "REVISION_OF"} {
		if !slices.ContainsFunc(p.edges, func(edge Edge) bool {
			return edge.From == src && edge.Relationship == rel && edge.To == "Identity/"+ledger
		}) {
			t.Fatal(src, rel)
		}
	}
	for _, bad := range [][]any{{}, {ledger, ledger}, {"Application/transaction/1.1.0"}, {"Application/transaction#missing"}, {"Application/transaction#publisher"}, {"Capability/transaction-processing"}} {
		e.Specification["specifies"] = bad
		if err := c.projectContract(e, &projection{nodes: map[string]doc{}}); err == nil {
			t.Errorf("accepted %v", bad)
		}
	}
}

func TestAuthorityWithGreenfieldAndPartialChange(t *testing.T) {
	c := sample(t)
	tx := c["Contract/transaction/2.0.0"]
	state := contractState(tx, "S2", "")
	a := agreementSpec{Specifies: []string{"Application/transaction"}, States: []doc{{"id": "empty", "role": "baseline"}, state}}
	check := func() error { return c.projectSubjects(tx, &projection{nodes: map[string]doc{}}, a) }
	if err := check(); err != nil {
		t.Fatal(err)
	}
	a.Specifies = []string{"Application/transaction#db"}
	if err := check(); err == nil {
		t.Fatal("partial scope allowed greenfield hosting")
	}
	a.States = []doc{state, contractState(tx, "S3", "")}
	if err := check(); err != nil {
		t.Fatal(err)
	}
	a.Specifies = []string{"Application/transaction#subsystem/data"}
	if err := check(); err != nil {
		t.Fatal(err)
	}
}

func TestPartialBindingAuthority(t *testing.T) {
	c := sample(t)
	e := c["Contract/transaction/2.0.0"]
	before := contractState(e, "S2", "")
	after := copyState(before)
	after["id"] = "new"
	obj(list(after["bindings"])[1])["output"] = "writer"
	if err := checkChangeAuthority(e.Key(), before, after, nil, map[string]bool{"Application/transaction#db": true}); err != nil {
		t.Fatal(err)
	}
	if err := checkChangeAuthority(e.Key(), before, after, nil, map[string]bool{"Application/transaction#api": true}); err == nil {
		t.Fatal("unrelated binding accepted")
	}
}
