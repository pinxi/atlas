package main

import (
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestDecisionIndependentReleaseOrder(t *testing.T) {
	seed := decisionSeed(sample(t))
	run := func(ids ...string) architecture {
		live := seed.Current
		history := []decisionRevision{seed}
		for _, id := range ids {
			c := decisionExample(id)
			c["lifecycle"] = doc{"status": "Released"}
			next, changes, issues := proposal(seed.Current, live, c)
			if len(issues) > 0 {
				t.Fatal(issues)
			}
			if id == "enterprise-database-rds" && len(history) > 1 {
				_, reviews := reviewProposal(history, live, next, c)
				if len(reviews) != 1 || !strings.HasSuffix(str(reviews[0]["review"]), "#reporting-lag") {
					t.Fatal(reviews)
				}
				out := doc{"changes": changes}
				decisionImpact(out, live, next)
				if len(out["impact"].([]doc)) != 0 || !slices.ContainsFunc(out["exposure"].([]doc), func(d doc) bool { return d["subject"] == "Application/billing#ledger" }) {
					t.Fatal("incorrect Billing impact")
				}
			}
			history = append(history, decisionRevision{Contract: c, Current: next})
			live = next
		}
		return live
	}
	left, right := run("orders-reporting-isolation", "enterprise-database-rds"), run("enterprise-database-rds", "orders-reporting-isolation")
	if !reflect.DeepEqual(left, right) || !reflect.DeepEqual(decisionEdges(left), decisionEdges(right)) {
		t.Fatal("release order changed the resulting architecture")
	}
	if len(left.Bindings) != len(seed.Current.Bindings) {
		t.Fatal("redundant connection")
	}
}

func TestDecisionFlatBindings(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	c := decisionExample("banking-recovery")
	const ledger = "Application/transaction#ledger"
	const primary = ledger + "-primary"
	const recovery = ledger + "-recovery"
	rows := list(obj(obj(c["specification"])["target"])["bindings"])
	slices.Reverse(rows)
	next, _, issues := proposal(a, a, c)
	if len(issues) != 0 || !reflect.DeepEqual(next.Implementations[primary], a.Implementations[primary]) || next.Bindings[recovery+"|primary"]["to"] != primary {
		t.Fatal(issues)
	}
	for key, b := range effectiveBindings(a) {
		if !reflect.DeepEqual(effectiveBindings(next)[key], b) {
			t.Fatal("changed existing caller", key)
		}
	}
	for _, v := range rows {
		obj(v)["remove"] = true
	}
	restored, _, issues := proposal(next, next, c)
	if len(issues) > 0 || restored.Implementations[recovery] != nil || !reflect.DeepEqual(restored.Bindings, a.Bindings) {
		t.Fatal(issues)
	}
	obj(rows[0])["information"] = "Information/transaction-record"
	if _, _, issues := proposal(next, next, c); len(issues) == 0 {
		t.Fatal("accepted field-level information on a binding")
	}
}

func TestDecisionInlineMembership(t *testing.T) {
	a := decisionSeed(sample(t)).Current
	c := decisionExample("ecommerce-returns-onboarding")
	added, _, issues := proposal(a, a, c)
	if len(issues) > 0 {
		t.Fatal(issues)
	}
	parent := "Platform/ecommerce"
	obj(obj(obj(obj(c["specification"])["target"])["logical"])[parent])["includes"] = []any{doc{"target": "Application/returns", "remove": true}}
	result, _, issues := proposal(added, added, c)
	if len(issues) > 0 || slices.Contains(refs(result.logical(parent)["includes"]), "Application/returns") || result.logical("Application/returns") == nil {
		t.Fatal("removed the Application instead of membership", issues)
	}
}
