package main

import (
	"bytes"
	"reflect"
	"testing"
)

func TestExplorerResponse(t *testing.T) {
	seed := decisionSeed(sample(t))
	const orders = "Application/orders"
	edited := deepDecision(seed.Current)
	edited.Records[orders]["name"] = "Updated Orders"
	history := []decisionRevision{seed, {Sequence: 2, Edited: orders, Current: edited}}
	before := raw(history)
	out := explorerResponse(history, "2026-12-01")
	if !bytes.Equal(before, raw(history)) {
		t.Fatal("assembling Explorer changed the journal")
	}
	if out["sequence"] != 2 || !reflect.DeepEqual(out["current"], edited) {
		t.Fatal("a record edit must advance the current selection")
	}
	want := []doc{{"sequence": 1, "contract": seed.Contract}}
	if !reflect.DeepEqual(out["history"], want) || !reflect.DeepEqual(out["examples"], seed.Examples) {
		t.Fatal("keep the initial examples and omit record edits from Contract summaries")
	}
	for field, value := range searchDecisionCatalog(history, nil) {
		if !reflect.DeepEqual(out[field], value) {
			t.Fatalf("Explorer differs from the unfiltered catalog in %s", field)
		}
	}
	_, coverage := selectionCoverage(edited)
	if !reflect.DeepEqual(out["coverage"], coverage) || !reflect.DeepEqual(out["streams"], streams) {
		t.Fatal("Explorer lost selection coverage or streams")
	}
}

func TestExplorerResponseEffectiveDate(t *testing.T) {
	seed := decisionSeed(sample(t))
	seed.Current.Records["Policy/effective/1"] = doc{"kind": "Policy", "specification": doc{
		"effectiveFrom": "2026-12-02", "scopes": []any{"Application/orders#api"},
		"includes": []any{"Policy/dynamic-secrets/2"},
	}}
	history := []decisionRevision{seed}
	before := explorerResponse(history, "2026-12-01")["conditions"].([]doc)
	after := explorerResponse(history, "2026-12-02")["conditions"].([]doc)
	if len(after) != len(before)+1 {
		t.Fatal("the new obligation must appear on its effective date")
	}
}
