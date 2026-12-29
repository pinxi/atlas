package main

import (
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestDecisionSeparateExposurePaths(t *testing.T) {
	const report, ledger, provider = "Application/orders#reporting", "Application/orders#ledger", "Platform/enterprise-database#relational"
	live := decisionSeed(sample(t)).Current
	live.Implementations[ledger] = doc{"blueprint": "Blueprint/managed-aurora/2.0.0"}
	next := deepDecision(live)
	delete(next.logical(report), "requires")
	next.Implementations[ledger] = doc{"provider": provider}
	out := doc{"changes": []doc{{"section": "logical", "key": report}, {"section": "implementations", "key": provider}}}
	decisionImpact(out, live, next)
	for _, row := range out["exposure"].([]doc) {
		if row["subject"] == report {
			t.Fatalf("path spans different states: %v", row["path"])
		}
	}
	if !slices.ContainsFunc(out["impact"].([]doc), func(d doc) bool { return d["subject"] == report }) {
		t.Fatal("lost Reporting's own change")
	}
}

func TestDecisionNamedIdentity(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	const key = "Application/orders#hosting"
	if a.Implementations[key] == nil {
		t.Fatal("missing source-scoped hosting")
	}
	obj(a.logical("Application/orders")["components"])["hosting"] = doc{"name": "collision"}
	if !strings.Contains(strings.Join(validateSelection(a), " "), "collision") {
		t.Fatal("named binding shadows Component")
	}
}

func TestDecisionConfigurationPatch(t *testing.T) {
	const provider = "Platform/enterprise-database#relational"
	a := decisionSeed(sample(t)).Current
	c := decisionExample("enterprise-database-change")
	sel := obj(list(obj(obj(c["specification"])["target"])["bindings"])[0])
	sel["configuration"] = doc{"engine": "mysql"}
	next, _, issues := proposal(a, a, c)
	if len(issues) > 0 || !reflect.DeepEqual(next.Implementations[provider]["configuration"], doc{"engine": "mysql", "readScaling": true}) {
		t.Fatalf("partial patch lost settings: %v %v", next.Implementations[provider], issues)
	}
}

func TestDecisionDeclaredSupport(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	const owner = "Platform/enterprise-database#relational"
	const ledger = "Application/orders#ledger"
	// Sharing a provider cannot implicitly publish internal features.
	a.logical(owner)["provides"] = []any{}
	caps, err := selectionCaps(a, ledger, map[string]bool{})
	if err != nil || len(caps) != 0 {
		t.Fatalf("unpublished features escaped: %v %v", caps, err)
	}
	a.logical(owner)["provides"] = []any{"Capability/read-scaling", "Capability/gpu-compute", "Capability/missing"}
	_, rows := selectionCoverage(a)
	statuses := map[string]string{}
	for _, row := range rows {
		if row["subject"] == owner {
			statuses[str(row["capability"])] = str(row["status"])
		}
	}
	if !reflect.DeepEqual(statuses, map[string]string{"Capability/read-scaling": "Supported", "Capability/gpu-compute": "Unsupported", "Capability/missing": "Unknown"}) {
		t.Fatal(statuses)
	}
}

func TestDecisionImpactKeepsCapabilities(t *testing.T) {
	const provider = "Platform/enterprise-database#relational"
	a := decisionSeed(sample(t)).Current
	want, err := selectionCaps(a, provider, map[string]bool{})
	if err != nil || len(want) == 0 {
		t.Fatalf("expected provider capabilities: %v %v", want, err)
	}
	slices.Sort(want)
	if got := technicalDetail(a, provider)["capabilities"]; !reflect.DeepEqual(got, slices.Compact(want)) {
		t.Fatalf("impact lost capabilities: %v, expected %v", got, want)
	}
}
