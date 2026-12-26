package main

import (
	"slices"
	"testing"
)

const (
	restrictedPII = "Policy/restricted-pii/1"
	workforceAPI  = "Application/workforce#api"
	directory     = "Application/workforce#directory"
	employeeInfo  = "Information/employee-record"
)

func TestDecisionInformationStorage(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	a.logical(restrictedPII)["effectiveFrom"] = "2026-03-01"
	if len(informationConditions(a, "2026-02-28")) != 0 {
		t.Fatal("Policy applied too early")
	}
	rows := informationConditions(a, "2026-03-01")
	if !slices.ContainsFunc(rows, func(row doc) bool {
		return row["subject"] == directory && row["capability"] == "Capability/encryption-at-rest" &&
			slices.Equal(row["path"].([]string), []string{restrictedPII, employeeInfo, workforceAPI, directory, "Blueprint/protected-storage/1.0.0"})
	}) {
		t.Fatal("missing storage path", rows)
	}
	for _, row := range rows {
		if row["status"] != "Required" || row["subject"] != directory && row["subject"] != workforceAPI {
			t.Fatal("unrelated output or tenant", row)
		}
	}
	for name, choice := range map[string]doc{"Unknown": nil, "Conflict": {"blueprint": "Blueprint/bare-metal-simulation/1.0.0"}} {
		a.Implementations[directory] = choice
		if !slices.ContainsFunc(informationConditions(a, "2026-03-01"), func(row doc) bool { return row["subject"] == directory && row["status"] == name }) {
			t.Fatalf("expected %s for %v", name, choice)
		}
	}
}

func TestDecisionInformationPublication(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	const stats = "Information/workforce-statistics"
	const client = "Application/regulatory#reports"
	a.Records[stats] = doc{"kind": "Information", "specification": doc{}}
	out := doc{"information": stats, "from": []any{employeeInfo}, "visibility": "enterprise"}
	a.logical(workforceAPI)["produces"] = append(list(a.logical(workforceAPI)["produces"]), out)
	a.logical(client)["consumes"] = []any{stats}
	check := func(want string) {
		t.Helper()
		got := ""
		for _, row := range informationConditions(a, "2026-03-01") {
			if row["subject"] == client {
				got = str(row["status"])
			}
		}
		if got != want {
			t.Fatalf("expected %q, got %q for %v", want, got, out)
		}
	}
	check("Unknown") // A different name is insufficient.
	out["transformation"] = "redistribute"
	check("Required")
	a.logical(restrictedPII)["propagate"] = false
	check("")
	a.logical(restrictedPII)["propagate"] = true
	out["transformation"] = "aggregate"
	check("Unknown")
	a.logical(workforceAPI)["inputs"] = doc{"requirements": []any{doc{"id": "anonymize"}}}
	check("")
	if !slices.ContainsFunc(informationConditions(a, "2026-03-01"), func(row doc) bool { return row["subject"] == workforceAPI && row["status"] == "Required" }) {
		t.Fatal("the producer still handles protected inputs")
	}
	delete(a.logical(restrictedPII), "permits")
	check("Required")
	if issues := validateLogicalRecords(a); len(issues) > 0 {
		t.Fatal(issues)
	}
	out["from"] = []any{"Information/not-here"}
	if len(validateLogicalRecords(a)) == 0 {
		t.Fatal("unresolved source accepted")
	}
}
