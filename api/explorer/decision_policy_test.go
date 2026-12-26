package main

import (
	"slices"
	"testing"
)

func TestDecisionSecrets(t *testing.T) {
	base := decisionSeed(sample(t)).Current
	const api = "Application/orders#api"
	next, _, issues := proposal(base, base, decisionExample("orders-secrets"))
	if len(issues) != 0 {
		t.Fatal(issues)
	}
	const day = "2026-12-02"
	for _, tc := range []struct {
		hours  float64
		status string
	}{{0, "Unknown"}, {24, "Conflict"}, {1, "Required"}} {
		if tc.hours > 0 {
			next.Implementations[api]["configuration"] = doc{"secretLifetimeHours": tc.hours}
		}
		rows := changedConditions(base, next, day, day)
		if len(rows) != 1 {
			t.Fatalf("unrequested feature propagated: %v", rows)
		}
		if !slices.ContainsFunc(rows, func(row doc) bool {
			return row["subject"] == api && row["policy"] == "Policy/dynamic-secrets/2" && row["status"] == tc.status && slices.Contains(row["path"].([]string), "Policy/workload-security/2")
		}) {
			t.Fatal(rows)
		}
		if slices.ContainsFunc(rows, func(row doc) bool { return row["subject"] != api }) {
			t.Fatal("unaffected subject in scope", rows)
		}
	}
	// A pinned term changes independently of a binding. An enterprise date
	// makes a new obligation applicable without adopting a new Blueprint.
	next = deepDecision(base)
	obj(list(obj(next.logical("Policy/dynamic-secrets/1")["inputs"])["requirements"])[0])["description"] = "Rotations must include an audit trail."
	if len(changedConditions(base, next, day, day)) != 7 {
		t.Fatal("Policy-only change lost")
	}
	base.Records["Policy/effective/1"] = doc{"kind": "Policy", "specification": doc{"effectiveFrom": day, "scopes": []any{api}, "includes": []any{"Policy/dynamic-secrets/2"}}}
	if rows := changedConditions(base, base, "2026-12-01", day); len(rows) != 1 || rows[0]["subject"] != api {
		t.Fatal(rows)
	}
}
func TestDecisionOfferingConditions(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	payment := func(a architecture) []doc {
		return slices.DeleteFunc(policyConditions(a, "2026-12-01"), func(row doc) bool { return row["id"] != "payment-client" })
	}
	rows := payment(a)
	if len(rows) != 1 || rows[0]["subject"] != "Application/orders#api" || rows[0]["status"] != "Required" {
		t.Fatal(rows)
	}
	delete(obj(list(a.logical("Application/orders#api")["requires"])[1]), "capabilities")
	if rows := payment(a); len(rows) != 1 || rows[0]["status"] != "Unknown" {
		t.Fatal(rows)
	}
}

func TestDecisionDirectSelectionRoles(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	const subject = "Application/orders#api"
	const workload = "Blueprint/kubernetes-workload/1.0.0"
	a.logical(subject)["inputs"] = doc{"capabilities": []any{"Capability/container-deployment"}}
	a.logical(workload)["outputs"] = doc{"requirements": []any{doc{"id": "client-image", "description": "Supply an image.", "capability": "Capability/container-deployment"}}}
	roles := map[string]string{}
	for _, row := range policyConditions(a, "2026-12-01") {
		if row["subject"] == subject {
			roles[str(row["id"])] = str(row["appliesTo"])
		}
	}
	if issues := validateSelection(a); len(issues) > 0 {
		t.Fatal(issues)
	}
	if roles["secret-lifetime"] != "provider" || roles["client-image"] != "consumer" {
		t.Fatalf("direct selection must account for both obligations: %v", roles)
	}
}

func TestDecisionConditionDelta(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	const day = "2026-12-01"
	const subject = "Application/orders#api"
	b, _, _ := proposal(a, a, decisionExample("orders-secrets"))
	rows := changedConditions(a, b, day, day)
	if len(rows) != 1 || obj(rows[0]["before"])["policy"] != "Policy/dynamic-secrets/1" || rows[0]["reason"] == nil {
		t.Fatalf("old and new secrets terms must both be visible: %v", rows)
	}
	delete(b.logical("Blueprint/kubernetes-workload/1.0.1"), "inputs")
	rows = changedConditions(a, b, day, day)
	if len(rows) != 1 || rows[0]["subject"] != subject || rows[0]["status"] != "Removed" {
		t.Fatalf("lost a removed term: %v", rows)
	}
}

// Compare terms as well as binding endpoints. Keep their origin paths so a
// repeated condition on two consumers or through two policies remains visible.
func changedConditions(live, next architecture, agreedOn, today string) []doc {
	return conditionDelta(live, next, policyConditions(live, agreedOn), policyConditions(next, today))
}

func TestDecisionScopedContractPolicy(t *testing.T) {
	base := decisionSeed(sample(t)).Current
	const api = "Application/orders#api"
	const bill = "Application/billing#api"
	const group = "Policy/workload-security/2"
	contract := decisionExample("orders-template-change")
	spec := obj(contract["specification"])
	spec["inputs"] = doc{"requirements": []any{group}}
	next, _, issues := proposal(base, base, contract)
	if len(issues) > 0 {
		t.Fatal(issues)
	}
	check := func(a architecture, contract, subject, role string) {
		t.Helper()
		var rows []doc
		for _, row := range policyConditions(a, "2026-12-01") {
			if row["origin"] == contract {
				rows = append(rows, row)
			}
		}
		if len(rows) != 1 || rows[0]["subject"] != subject || rows[0]["appliesTo"] != role || !slices.Contains(rows[0]["path"].([]string), group) {
			t.Fatalf("expected %s %s from %s, got %v", role, subject, contract, rows)
		}
	}
	check(next, agreementID(contract), api, "provider")
	spec["inputs"] = doc{"requirements": []any{doc{"policy": group, "appliesTo": []any{bill}}}}
	if _, _, issues := proposal(base, base, contract); !slices.Contains(issues, "requirement outside agreement scope: "+bill) {
		t.Fatal("Orders cannot impose its input on Billing", issues)
	}
	const agreement = "Contract/billing-api/1"
	next.Records[agreement] = doc{"kind": "Contract", "specification": doc{"scopes": []any{bill}, "outputs": doc{"requirements": []any{doc{"policy": group, "capability": "Capability/payment-processing"}}}}}
	check(next, agreement, api, "consumer")
}
