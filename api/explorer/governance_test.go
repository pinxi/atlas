package main

import (
	"reflect"
	"slices"
	"testing"
)

func TestGovernanceEvidence(t *testing.T) {
	e := &Entity{Kind: "Blueprint", ID: "private-api", Version: "1.0.0", Governance: doc{"requiredDomains": []any{"Architecture", "Security"}}, Specification: doc{"x": 1}}
	seedGovernance(e)
	c := Catalog{e.Key(): e}
	status := func() any { return eligibility(c, nil, e.Key())["approvalStatus"] }
	d := doc{"status": "Approved", "actor": "Architect", "effectiveOn": "2025-01-01", "reference": "TEST-1", "notes": "Reason"}
	for k, v := range (doc{"actor": " ", "recordedAt": "spoof", "specificationDigest": "spoof", "domain": "Unknown", "type": "exception", "reviewBy": "2024-01-01"}) {
		old, ok := d[k]
		d[k] = v
		if appendReview(e, d) == nil {
			t.Fatal("accepted", k)
		}
		if ok {
			d[k] = old
		} else {
			delete(d, k)
		}
	}
	if err := appendReview(e, d); err != nil {
		t.Fatal(err)
	}
	if status() != "Not reviewed" {
		t.Fatal(status())
	}
	d["domain"] = "Security"
	if err := appendReview(e, d); err != nil {
		t.Fatal(err)
	}
	if status() != "Approved" {
		t.Fatal(status())
	}
	d["effectiveOn"] = "2024-01-01"
	if appendReview(e, d) != errEarlierReview {
		t.Fatal("backdated decision")
	}
	if len(list(e.Governance["reviews"])) != 2 {
		t.Fatal(e.Governance)
	}
	if err := validateGovernance(e); err != nil {
		t.Fatal(err)
	}
	e.Specification["x"] = 2
	if status() != "Specification changed" {
		t.Fatal(status())
	}
}

func TestSeedApprovalAndDependency(t *testing.T) {
	c := sample(t)
	for _, e := range c {
		seedGovernance(e)
	}
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	edges := p.edges
	key := "Blueprint/private-api/1.0.0"
	artifact := "Blueprint/compute/1.0.0"
	if c[key] == nil || c[artifact] == nil {
		t.Fatal("missing reference record")
	}
	status := eligibilityAt(c, edges, key, "2026-12-16")
	if status["approvalStatus"] != "Approved" || status["eligible"] != false {
		t.Fatal(status)
	}
	findings := status["findings"].([]doc)
	if !slices.ContainsFunc(findings, func(f doc) bool {
		return f["message"] == "Engineering certification · Expired" && obj(f["evidence"])["reference"] == "DEMO-ASG-ARTIFACT" && len(f["path"].([]string)) == 2
	}) {
		t.Fatal(findings)
	}
	impacted := impact(c, edges, artifact).([]doc)
	if !slices.ContainsFunc(impacted, func(d doc) bool { return d["key"] == key }) {
		t.Fatal(impacted)
	}
	for _, consumer := range []string{"Application/orders/1.1.0", "Application/billing/1.0.0", "Contract/orders/1.0.0"} {
		if !slices.ContainsFunc(impacted, func(d doc) bool { return d["key"] == consumer }) {
			t.Fatalf("missing consumer %s", consumer)
		}
	}
	slices.Reverse(edges)
	if !reflect.DeepEqual(impacted, impact(c, edges, artifact)) {
		t.Fatal("unstable consumer ordering")
	}
}

func TestScopedImpact(t *testing.T) {
	c := Catalog{"P3": {}, "P4": {}, "Shared": {}, "Worker": {}}
	edges := []Edge{{From: "P3", To: "Worker", Relationship: "INCLUDES"}, {From: "P4", To: "Worker", Relationship: "INCLUDES"}, {From: "Worker", To: "Shared", Relationship: "BINDS_TO", Properties: doc{"scope": "P3"}}}
	got := impact(c, edges, "Shared").([]doc)
	if len(got) != 1 || got[0]["key"] != "P3" || !slices.Equal(got[0]["path"].([]string), []string{"Shared", "Worker", "P3"}) {
		t.Fatal(got)
	}
}
