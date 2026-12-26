package main

import (
	"bytes"
	"strings"
	"testing"
	"time"
)

func TestDecisionLifecycle(t *testing.T) {
	history := []decisionRevision{{Sequence: 1, Contract: doc{"id": "initial-architecture", "version": "0", "lifecycle": doc{"status": "Released"}}}}
	stage := func(action string, contract doc, baseline int, ok bool) doc {
		t.Helper()
		before := raw(history)
		req := decisionRequest{Sequence: len(history), Baseline: baseline, Contract: contract}
		err := req.prepare(history, action)
		if (err == nil) != ok {
			t.Fatalf("%s: expected success=%v, got %v", action, ok, err)
		}
		if !bytes.Equal(before, raw(history)) {
			t.Fatal("preparation rewrote frozen history")
		}
		if ok && action != "preview" {
			history = append(history, decisionRevision{Sequence: len(history) + 1, Contract: req.Contract})
		}
		return req.Contract
	}
	c := doc{"kind": "Contract", "id": "orders-change", "name": "Orders change", "version": 1, "specification": doc{"scopes": []any{"Application/orders"}}}
	stage("release", c, 1, false)
	stage("validate", c, 1, false)
	assess := stage("save", c, 0, true)
	if obj(assess["lifecycle"])["status"] != "Assess" || assess["comparisonDate"] != nil || assess["baselineSequence"] != 1 {
		t.Fatal("first save must capture the baseline")
	}
	stage("save", assess, 2, false)
	stage("build", assess, 2, false)
	build := stage("build", deepDecision(assess), 1, true)
	if obj(build["lifecycle"])["status"] != "Build" || build["comparisonDate"] != time.Now().UTC().Format(time.DateOnly) {
		t.Fatal("Build must freeze comparison date")
	}
	stage("release", build, 1, false)
	stage("save", build, 1, false)
	for _, field := range []string{"comparisonDate", "baselineSequence", "name", "lifecycle", "specification"} {
		edited := deepDecision(build)
		edited[field] = "edited after build"
		stage("validate", edited, 1, false)
	}
	// HTTP requests normalize JSON numbers to floats. Journal objects may
	// still contain Go integers before storage.
	frozen := stage("preview", deepDecision(build), 1, true)
	validated := stage("validate", frozen, 1, true)
	if obj(validated["lifecycle"])["status"] != "Validate" || validated["comparisonDate"] != build["comparisonDate"] {
		t.Fatal("Validate changed the agreement")
	}
	released := stage("release", deepDecision(validated), 0, true)
	if obj(released["lifecycle"])["status"] != "Released" || released["comparisonDate"] != build["comparisonDate"] {
		t.Fatal("Release changed the agreement")
	}
	stage("release", validated, 1, false)
	stage("save", released, 1, false)
	revision := deepDecision(c)
	revision["version"] = "2"
	stage("build", revision, 1, false)
	second := stage("build", revision, 0, true)
	if second["baselineSequence"] != 5 {
		t.Fatal("new agreement must start from current")
	}
	revision["version"] = "3"
	stage("save", revision, 0, true)
	stage("validate", second, 5, false)
}

func TestDecisionImmutablePins(t *testing.T) {
	seed := decisionSeed(sample(t))
	const policy = "Policy/dynamic-secrets/3"
	const draft = "Blueprint/private-api/1.1.0"
	for _, pin := range []string{policy, draft} {
		c := decisionExample("orders-secrets")
		spec := obj(c["specification"])
		if pin == draft {
			obj(list(obj(spec["target"])["bindings"])[0])["to"] = pin
		} else {
			spec["inputs"] = doc{"requirements": []any{pin}}
		}
		_, _, issues := proposal(seed.Current, seed.Current, c)
		if !strings.Contains(strings.Join(issues, " "), "editable draft "+pin) {
			t.Errorf("mutable pin %s could be frozen: %v", pin, issues)
		}
	}
	seed.Current.logical("Policy/workload-security/1")["includes"] = []any{policy}
	if !strings.Contains(strings.Join(validateLogicalRecords(seed.Current), " "), "editable draft "+policy) {
		t.Fatal("published policy group can change via a mutable child")
	}
}
