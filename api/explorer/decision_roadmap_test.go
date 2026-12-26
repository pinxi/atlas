package main

import (
	"net/url"
	"reflect"
	"strings"
	"testing"
)

func TestDecisionRoadmap(t *testing.T) {
	seed := decisionSeed(sample(t))
	before := deepDecision(seed)
	history := []decisionRevision{seed}
	for _, test := range []struct{ subject, id, category string }{
		{"Application/orders", "orders-reporting-isolation", "Direct"},
		{"Platform/ecommerce", "orders-reporting-isolation", "Member"},
		{"Application/orders#reporting", "enterprise-database-rds", "Provider"},
		{"Application/billing", "orders-reporting-isolation", ""},
		{"Application/settlement", "messaging-partitions", "Provider"},
		{"Application/returns", "ecommerce-returns-onboarding", "Member"},
		{"Platform/banking", "banking-recovery", "Member"},
	} {
		result := decisionRoadmap(history, url.Values{"subject": {test.subject}})
		category := ""
		for _, row := range result["entries"].([]doc) {
			if obj(row["contract"])["id"] == test.id {
				category = str(row["category"])
				if path := row["path"].([]string); len(path) == 0 || path[0] != test.subject {
					t.Fatal(path)
				}
			}
		}
		if category != test.category {
			t.Fatalf("%s %s: expected %q, got %q", test.subject, test.id, test.category, category)
		}
	}
	if !reflect.DeepEqual(before, seed) {
		t.Fatal("roadmap changed the production selection")
	}
}

func TestDecisionCombinedRoadmap(t *testing.T) {
	seed := decisionSeed(sample(t))
	preview := func(first, second string) doc {
		return obj(decisionRoadmap([]decisionRevision{seed}, url.Values{"include": {"Contract/" + first + "/1", "Contract/" + second + "/1"}})["combined"])
	}
	for _, test := range []struct{ first, second, issue string }{
		{"orders-reporting-isolation", "enterprise-database-rds", ""},
		{"orders-reporting-isolation", "enterprise-database-change", "reporting"},
		{"messaging-partitions", "messaging-compatible-provider", "concurrent change"},
		{"market-risk-gpu", "market-risk-memory", "alternatives"},
	} {
		p := preview(test.first, test.second)
		issues := strings.Join(p["issues"].([]string), " ")
		if test.issue == "" && (issues != "" || len(p["changes"].([]doc)) != 2 || len(p["impact"].([]doc)) == 0 || len(p["exposure"].([]doc)) == 0) || !strings.Contains(issues, test.issue) {
			t.Fatalf("%s + %s: %v", test.first, test.second, issues)
		}
		if !reflect.DeepEqual(p, preview(test.second, test.first)) {
			t.Fatal("preview depends on selection order")
		}
	}
}

func TestDecisionCombinedProviderRepair(t *testing.T) {
	seed := decisionSeed(sample(t))
	base, _, _ := proposal(seed.Current, seed.Current, decisionExample("orders-reporting-isolation"))
	provider := decisionExample("enterprise-database-change")
	// Withdraw the advertised capability as well as its implementation.
	obj(obj(provider["specification"])["target"])["logical"] = doc{
		"Platform/enterprise-database#relational": doc{"provides": []any{doc{"target": "Capability/read-scaling", "remove": true}}},
	}
	consumer := decisionExample("orders-reporting-isolation")
	consumer["id"] = "release-reporting-requirement"
	spec := obj(consumer["specification"])
	spec["target"] = reportingDefault()
	choices := map[string]roadmapChoice{
		"provider":  {provider, base, base},
		"reporting": {consumer, base, base},
	}
	if issues := combinedRoadmap(base, choices, []string{"provider"})["issues"].([]string); len(issues) == 0 {
		t.Fatal("provider cannot drop a required feature by itself")
	}
	for _, ids := range [][]string{{"provider", "reporting"}, {"reporting", "provider"}} {
		out := combinedRoadmap(base, choices, ids)
		if issues := out["issues"].([]string); len(issues) > 0 || len(out["changes"].([]doc)) != 3 {
			t.Fatal(issues)
		}
	}
}
