package main

import (
	"reflect"
	"slices"
	"testing"
)

const (
	workloadBase   = "Blueprint/kubernetes-workload/1.0.0"
	workloadWorker = "Blueprint/kubernetes-worker/1.0.0"
)

func TestDecisionBlueprintMandatoryHosting(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	a.logical(workloadWorker)["requires"] = doc{"hosting": doc{"optional": true}}
	delete(a.Bindings, "Application/orders#reporting|hosting")
	if _, err := blueprintSpec(a, workloadWorker); err == nil {
		t.Error("Worker must not make the inherited hosting input optional")
	}
	if len(validateSelection(a)) == 0 {
		t.Error("Reporting cannot run without hosting")
	}
}

func TestDecisionBlueprintRefinement(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	base, worker := a.logical(workloadBase), a.logical(workloadWorker)
	base["configuration"] = doc{
		"encrypted": doc{"default": true},
		"capacity":  doc{"minimum": 1.0, "maximum": 8.0, "default": 2.0},
		"tier":      doc{"options": []any{"a", "b"}},
	}
	base["constraints"] = doc{"fixed": []any{"encrypted"}, "overrides": []any{"capacity", "tier"}}
	for _, section := range []string{"inputs", "outputs"} {
		base[section] = doc{"requirements": []any{"Policy/secrets/1"}}
		worker[section] = doc{"requirements": []any{"Policy/batch/1"}}
	}
	worker["configuration"] = doc{"capacity": doc{"default": 4.0, "minimum": 2.0}, "tier": doc{"options": []any{"b"}}}
	original := deepDecision(base)
	spec, err := blueprintSpec(a, workloadWorker)
	if err != nil || !reflect.DeepEqual(original, base) {
		t.Fatal("valid refinement failed or modified parent", err)
	}
	for _, section := range []string{"inputs", "outputs"} {
		if !slices.Equal(refs(obj(spec[section])["requirements"]), []string{"Policy/secrets/1", "Policy/batch/1"}) {
			t.Fatal("lost inherited terms", section, spec[section])
		}
	}
	if validateBlueprintValue(spec, "capacity", 1.0) == nil || validateBlueprintValue(spec, "capacity", 9.0) == nil || validateBlueprintValue(spec, "tier", "a") == nil {
		t.Fatal("did not enforce merged bounds")
	}
	for _, patch := range []doc{
		{"encrypted": doc{"default": false}},
		{"capacity": doc{"maximum": 10.0}},
		{"capacity": doc{"minimum": 3.0}},
		{"capacity": doc{"default": 9.0}},
		{"tier": doc{"options": []any{"a", "c"}}},
	} {
		worker["configuration"] = patch
		if _, err := blueprintSpec(a, workloadWorker); err == nil {
			t.Fatalf("allowed %v", patch)
		}
	}
}

func TestDecisionBlueprintComposition(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	const shared = "Blueprint/shared-kubernetes-hosting/1.0.0"
	const dedicated = "Blueprint/dedicated-kubernetes/1.0.0"
	worker := a.logical(workloadWorker)
	worker["includes"] = []any{shared}
	spec, err := blueprintSpec(a, workloadWorker)
	if err != nil || obj(spec["internalFulfillment"])["hosting"] != shared || obj(spec["requires"])["hosting"] != nil {
		t.Fatal("unique internal provider", err, spec)
	}
	if slices.Contains(refs(spec["provides"]), "Capability/kubernetes-hosting") {
		t.Fatal("internal hosting exposed")
	}
	a.logical(workloadBase)["includes"] = []any{shared}
	worker["includes"] = []any{dedicated}
	spec, err = blueprintSpec(a, workloadWorker)
	if err != nil || obj(spec["requires"])["hosting"] == nil || !reflect.DeepEqual(spec["configuration"], a.logical(workloadBase)["configuration"]) {
		t.Fatal("ambiguous input or private configuration", err, spec)
	}
	for _, part := range []string{"Blueprint/missing", workloadWorker} {
		a.logical(workloadBase)["includes"] = []any{part}
		if _, err := blueprintSpec(a, workloadWorker); err == nil {
			t.Fatal("allowed invalid inclusion", part)
		}
	}
}

func TestDecisionBlueprintMultipleOrigins(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	a.Records[workloadBase]["lifecycle"] = doc{"support": "Deprecated", "deprecation": "hard"}
	a.logical(workloadWorker)["includes"] = []any{"Blueprint/private-kubernetes-service/1.0.0"}
	change := doc{"section": "implementations", "key": "Application/orders#reporting"}
	rows := blueprintAdvisories(a, []doc{change, change})
	if len(rows) != 1 || rows[0]["severity"] != "hard" || len(rows[0]["paths"].([][]string)) != 2 {
		t.Fatal(rows)
	}
}

func TestDecisionBlueprintSharedWarnings(t *testing.T) {
	live := decisionSeed(sample(t)).Current
	live.Records[workloadBase]["lifecycle"] = doc{"support": "Deprecated", "deprecation": "soft"}
	changes := []doc{}
	for key := range live.Implementations {
		changes = append(changes, doc{"key": key, "section": "implementations"})
	}
	warnings := func(a architecture) []doc {
		all := blueprintAdvisories(a, changes)
		return slices.DeleteFunc(all, func(w doc) bool { return w["blueprint"] != workloadBase })
	}
	before := warnings(live)
	slices.Reverse(changes)
	if !reflect.DeepEqual(before, warnings(live)) {
		t.Error("order of changes affected the advisory results")
	}
	if len(before) != 7 {
		t.Fatalf("expected 7 consumers, got %d: %v", len(before), before)
	}
	next, _, issues := proposal(live, live, decisionExample("orders-template-change"))
	if len(issues) > 0 {
		t.Fatal(issues)
	}
	after := warnings(next)
	if len(after) != 6 || slices.ContainsFunc(after, func(w doc) bool { return w["subject"] == "Application/orders#api" }) {
		t.Fatalf("only Orders API upgrades: %v", after)
	}
	if next.Implementations["Application/billing#api"]["blueprint"] != workloadBase {
		t.Fatal("Billing must stay pinned")
	}
	if !slices.ContainsFunc(after, func(w doc) bool {
		return w["subject"] == "Application/orders#reporting" && w["severity"] == "soft" &&
			reflect.DeepEqual(w["paths"], [][]string{{"Application/orders#reporting", workloadWorker, workloadBase}})
	}) {
		t.Fatalf("missing inherited advisory: %v", after)
	}
}
