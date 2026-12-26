package main

import (
	"slices"
	"testing"
)

func TestBankingScopedAcceptance(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	s := e.Specification
	common := obj(list(s["requirements"])[0])
	criteria := list(common["acceptanceCriteria"])
	common["acceptanceCriteria"] = slices.Delete(slices.Clone(criteria), 3, 4)
	for _, id := range []string{"p3", "p4"} {
		criterion := criteria[3]
		if id == "p4" {
			criterion = doc{"id": "AC-06", "description": "Replay settlement-v2 with zero reconciliation differences"}
			s["testing"] = append(list(s["testing"]), doc{"id": "TEST-02", "description": "Replay", "category": "Integration", "criteria": []any{"AC-06"}})
			s["evidenceRequirements"] = append(list(s["evidenceRequirements"]), doc{"id": "ER-03", "classification": "Report", "issuer": "Operations", "tests": []any{"TEST-02"}})
			s["approvalRequirements"] = append(list(s["approvalRequirements"]), doc{"id": "AP-03", "domain": "Operations", "authority": "Operations", "purpose": "Acceptance", "criteria": []any{"AC-06"}})
		}
		s["requirements"] = append(list(s["requirements"]), doc{"id": "replay-" + id, "description": "Reconcile", "category": "Functional", "intent": "preserve", "options": []any{id}, "mappings": []any{"M01"}, "acceptanceCriteria": []any{criterion}})
	}
	if err := validateAgreement(c, e); err != nil {
		t.Fatal(err)
	}
	r := obj(list(s["requirements"])[1])
	for _, bad := range []any{[]any{}, []any{"p2"}, []any{"missing"}, []any{"p3", "p3"}} {
		r["options"] = bad
		if err := validateAgreement(c, e); err == nil {
			t.Fatal("invalid options", bad)
		}
	}
	r["options"] = []any{"p3"}
	if acceptanceScope(e, "p4")["AC-04"] || !acceptanceScope(e, "p4")["AC-03"] {
		t.Fatal("wrong P4 criteria")
	}
	record := func(id, state string, ok bool) {
		entry := doc{"requirement": id, "reference": "external-" + id}
		if state != "" {
			entry["state"] = state
		}
		ledger := "evidence"
		if id[:2] == "AP" {
			ledger = "approvals"
			entry["decision"] = "Approved"
		} else {
			entry["result"] = "Passed"
		}
		err := appendExternal(e, doc{"collection": ledger, "entry": entry})
		if (err == nil) != ok {
			t.Fatalf("%s %s: %v", id, state, err)
		}
	}
	record("ER-01", "", false)
	record("ER-03", "p3", false)
	record("AP-01", "", true)
	for _, id := range []string{"ER-01", "ER-02", "AP-02"} {
		record(id, "p3", true)
	}
	if issues := stateAcceptanceIssues(e, "p3"); len(issues) != 0 {
		t.Fatal(issues)
	}
	if issues := stateAcceptanceIssues(e, "p4"); len(issues) != 5 {
		t.Fatal(issues)
	}
	for _, id := range []string{"ER-01", "ER-02", "ER-03", "AP-02", "AP-03"} {
		record(id, "p4", true)
	}
	if issues := stateAcceptanceIssues(e, "p4"); len(issues) != 0 {
		t.Fatal(issues)
	}
	if err := appendExternal(e, doc{"collection": "evidence", "entry": doc{
		"requirement": "ER-01", "state": "p4", "reference": "failed-replay", "result": "Failed",
	}}); err != nil {
		t.Fatal(err)
	}
	if issues := stateAcceptanceIssues(e, "p4"); !slices.Equal(issues, []string{"missing Passed for ER-01"}) {
		t.Fatal("latest matching result lost", issues)
	}
	if issues := stateAcceptanceIssues(e, "p3"); len(issues) != 0 {
		t.Fatal("P4 failure leaked into P3", issues)
	}
	common["description"] = "New scope"
	if len(stateAcceptanceIssues(e, "p3")) == 0 {
		t.Fatal("stale evidence counted")
	}
}
