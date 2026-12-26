package main

import (
	"reflect"
	"strings"
	"testing"
)

func TestDecisionIsolation(t *testing.T) {
	base := decisionSeed(sample(t)).Current
	examples := decisionExamples()
	report := examples[0]
	key := "Application/orders#reporting|database"
	target, changes, issues := proposal(base, base, report)
	if len(issues) != 0 || len(changes) != 1 || changes[0]["key"] != "Application/orders#reporting" || changes[0]["section"] != "logical" || target.Bindings[key] != nil || !reflect.DeepEqual(target.Implementations, base.Implementations) {
		t.Fatalf("%v %v", changes, issues)
	}
	if base.Bindings[key] != nil || effectiveBindings(target)[key]["access"] != "read" {
		t.Fatal("baseline or access changed")
	}
	if !reflect.DeepEqual(decisionEdges(target), decisionEdges(deepDecision(target))) {
		t.Fatal("non-deterministic edges")
	}
	bad := deepDecision(report)
	obj(bad["specification"])["scopes"] = []any{"Application/orders#ledger"}
	_, _, issues = proposal(base, base, bad)
	if !strings.Contains(strings.Join(issues, " "), "outside agreement") {
		t.Fatal(issues)
	}
	_, _, issues = proposal(target, target, examples[1])
	if !strings.Contains(strings.Join(issues, " "), "reporting") || !strings.Contains(strings.Join(issues, " "), "relational") {
		t.Fatal(issues)
	}
	undo := deepDecision(report)
	spec := obj(undo["specification"])
	spec["target"] = reportingDefault()
	restored, _, issues := proposal(target, target, undo)
	if len(issues) > 0 || len(refs(effectiveBindings(restored)[key]["capabilities"])) != 0 || effectiveBindings(restored)[key]["access"] != "read" {
		t.Fatal(issues)
	}
	concurrent := deepDecision(target)
	obj(list(concurrent.logical("Application/orders#reporting")["requires"])[0])["capabilities"] = []any{"Capability/schema-isolation"}
	_, _, issues = proposal(target, concurrent, undo)
	if !strings.Contains(strings.Join(issues, " "), "concurrent") {
		t.Fatal(issues)
	}
}
func decisionExample(id string) doc {
	for _, c := range decisionExamples() {
		if c["id"] == id {
			return c
		}
	}
	panic(id)
}
func TestDecisionLogicalMerge(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	reporting, _, issues := proposal(a, a, decisionExample("orders-reporting-isolation"))
	if len(issues) > 0 {
		t.Fatal(issues)
	}
	archive := decisionExample("orders-historical-archive")
	b, _, issues := proposal(a, reporting, archive)
	if len(issues) > 0 {
		t.Fatal(issues)
	}
	if a.logical("Application/orders#archive") != nil || b.logical("Application/orders#archive") == nil || !reflect.DeepEqual(b.Bindings["Application/orders#reporting|database"], reporting.Bindings["Application/orders#reporting|database"]) {
		t.Fatal("lost concurrent selection or mutable baseline")
	}
	c, changes, issues := proposal(a, b, decisionExample("ecommerce-returns-onboarding"))
	if len(issues) > 0 || len(changes) != 1 || !reflect.DeepEqual(b.Implementations, c.Implementations) {
		t.Fatal(issues)
	}
	d := obj(archive["specification"])
	d["target"] = doc{"logical": doc{"Application/orders#archive": doc{"remove": true}}}
	if _, _, issues := proposal(c, c, archive); len(issues) == 0 {
		t.Fatal("dangling references after retirement")
	}
	invalid := decisionExample("orders-historical-archive")
	obj(obj(list(obj(obj(invalid["specification"])["target"])["bindings"])[0])["configuration"])["retentionYears"] = float64(1)
	if _, _, issues := proposal(a, a, invalid); len(issues) == 0 {
		t.Fatal("unsafe retention override")
	}
}
func TestDecisionExposure(t *testing.T) {
	base := decisionSeed(sample(t)).Current
	live, _, issues := proposal(base, base, decisionExample("orders-reporting-isolation"))
	if len(issues) > 0 {
		t.Fatal(issues)
	}
	assess := func(c doc) doc {
		next, changes, issues := proposal(live, live, c)
		out := doc{"changes": changes, "issues": issues}
		decisionImpact(out, live, next)
		return out
	}
	out := assess(decisionExample("enterprise-database-change"))
	failures := out["impact"].([]doc)
	if len(failures) != 2 {
		t.Fatal(failures)
	}
	if !strings.Contains(string(raw(failures)), "Application/orders#reporting") || strings.Contains(string(raw(failures)), "billing") {
		t.Fatal("incorrect impacted consumers")
	}
	if !strings.Contains(string(raw(out["exposure"])), "Application/billing#ledger") {
		t.Fatal("missing co-tenant")
	}
	if !strings.Contains(string(raw(failures)), `["Application/orders#reporting","Application/orders#ledger","Platform/enterprise-database#relational"]`) {
		t.Fatal(failures)
	}
	// A different engine with the same provider commitment has no lost capability.
	change := decisionExample("enterprise-database-change")
	impl := obj(list(obj(obj(change["specification"])["target"])["bindings"])[0])
	impl["configuration"] = doc{"readScaling": true, "engine": "mysql"}
	compatible := assess(change)
	if len(compatible["impact"].([]doc)) != 0 || len(compatible["exposure"].([]doc)) == 0 {
		t.Fatal(compatible["impact"])
	}
}
func TestDecisionPinnedProvider(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	provider := decisionExample("enterprise-database-rds")
	consumer := doc{"kind": "Contract", "id": "use-shared-ledger", "version": "1", "specification": doc{
		"scopes": []any{"Application/orders#ledger"},
		"target": doc{"bindings": []any{doc{
			"from": "Application/orders#ledger", "to": "Platform/enterprise-database#relational",
			"allocation": "schema", "providerContract": agreementID(provider),
		}}},
	}}
	if _, _, issues := proposal(a, a, consumer); len(issues) != 1 || !strings.Contains(issues[0], "awaits") {
		t.Fatal(issues)
	}
	choices := map[string]roadmapChoice{"consumer": {consumer, a, a}, "provider": {provider, a, a}}
	if issues := combinedRoadmap(a, choices, []string{"provider", "consumer"})["issues"].([]string); len(issues) > 0 {
		t.Fatal(issues)
	}
	selected, _, _ := proposal(a, a, provider)
	if _, _, issues := proposal(a, selected, consumer); len(issues) > 0 {
		t.Fatal(issues)
	}
}

func reportingDefault() doc {
	return doc{"logical": doc{"Application/orders#reporting": doc{"requires": []any{doc{"requirement": "database", "target": "Application/orders#ledger", "access": "read"}}}}}
}
