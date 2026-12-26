package main

import (
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestDecisionReviews(t *testing.T) {
	seed := decisionSeed(sample(t))
	original := deepDecision(seed)
	history := []decisionRevision{seed}
	live := seed.Current
	update := decisionExample("messaging-compatible-provider")
	next, _, issues := proposal(live, live, update)
	if len(issues) > 0 {
		t.Fatal(issues)
	}
	_, reviews := reviewProposal(history, live, next, update)
	if len(reviews) != 1 || reviews[0]["status"] != "Reassess" || reviews[0]["reference"] != nil || len(list(reviews[0]["criteria"])) != 1 || !reflect.DeepEqual(seed, original) {
		t.Fatal(reviews)
	}
}

func TestDecisionReviewScope(t *testing.T) {
	seed := decisionSeed(sample(t))
	report := decisionExample("orders-reporting-isolation")
	live, _, _ := proposal(seed.Current, seed.Current, report)
	controls, _ := reviewProposal([]decisionRevision{seed}, seed.Current, live, report)
	if len(controls) != 1 || controls[0]["id"] != "tolerate-replication-lag" || controls[0]["subject"] != "Application/orders#reporting" {
		t.Fatal(controls)
	}
	report["lifecycle"] = doc{"status": "Released"}
	history := []decisionRevision{seed, {Sequence: 2, Contract: report, Current: live}}
	for _, id := range []string{"orders-historical-archive", "enterprise-database-rds", "market-risk-gpu", "market-risk-memory"} {
		c := decisionExample(id)
		next, _, _ := proposal(live, live, c)
		controls, reviews := reviewProposal(history, live, next, c)
		expected := map[string]string{"enterprise-database-rds": "reporting-lag", "market-risk-gpu": "simulation-parity", "market-risk-memory": "simulation-parity"}[id]
		if expected == "" && len(reviews) != 0 || expected != "" && (len(reviews) != 1 || !strings.HasSuffix(str(reviews[0]["review"]), "#"+expected)) {
			t.Fatalf("unexpected reviews for %s: %v", id, reviews)
		}
		gpu := slices.ContainsFunc(controls, func(row doc) bool {
			return row["id"] == "gpu-runtime" && row["subject"] == "Application/risk#simulation"
		})
		if gpu != (id == "market-risk-gpu") {
			t.Fatalf("GPU controls for %s: %v", id, controls)
		}
	}
}

func TestDecisionWorkforceIsolation(t *testing.T) {
	seed := decisionSeed(sample(t))
	next := deepDecision(seed.Current)
	bp := next.logical("Blueprint/shared-kubernetes-hosting/1.0.0")
	bp["provides"] = []any{"Capability/kubernetes-hosting"}
	if !slices.ContainsFunc(validateSelection(next), func(msg string) bool {
		return strings.Contains(msg, "Application/workforce#api|hosting") && strings.Contains(msg, "tenant-isolation")
	}) {
		t.Fatal("workforce isolation must be required independently of shared hosting")
	}
	next = deepDecision(seed.Current)
	next.Implementations["Application/workforce#hosting"]["provider"] = "Platform/other#hosting"
	_, reviews := reviewProposal([]decisionRevision{seed}, seed.Current, next, doc{})
	if len(reviews) != 1 || !strings.HasSuffix(str(reviews[0]["review"]), "#workforce-isolation") {
		t.Fatal(reviews)
	}
}

func TestDecisionBlueprintEligibility(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	key := "Application/orders#api"
	a.Implementations[key] = doc{"blueprint": "Blueprint/private-api/0.9.1"}
	findings := blueprintAdvisories(a, []doc{{"section": "implementations", "key": key}})
	if !slices.ContainsFunc(findings, func(row doc) bool { return row["message"] == "Deprecated" }) {
		t.Fatal(findings)
	}
}

func reviewProposal(history []decisionRevision, live, next architecture, c doc) ([]doc, []doc) {
	controls := changedConditions(live, next, reviewDate(c), reviewDate(c))
	return controls, reassessments(history, live, next, c, controls)
}
