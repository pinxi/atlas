package main

import (
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func publicationChange(id, source, info, via, visibility, replacement string) doc {
	offer := func() doc {
		v := doc{"information": info}
		if via != "" {
			v["via"] = via
		}
		return v
	}
	delta := offer()
	if visibility == "" {
		delta["remove"] = true
	} else {
		delta["visibility"] = visibility
	}
	scopes := []any{source}
	logical := doc{source: doc{"produces": []any{delta}}}
	if replacement != "" {
		scopes = append(scopes, replacement)
		v := offer()
		v["visibility"] = "enterprise"
		logical[replacement] = doc{"produces": []any{v}}
	}
	return doc{"kind": "Contract", "id": id, "version": "1", "name": id,
		"specification": doc{"scopes": scopes, "target": doc{"logical": logical}}}
}

func TestDecisionInformationImpact(t *testing.T) {
	const api, report, info = "Application/orders#api", "Application/orders#reporting", "Information/order-created"
	seed := decisionSeed(sample(t))
	live := seed.Current
	initial := raw(live)
	for _, tc := range []struct{ name, visibility, replacement, status string }{
		{"withdraw", "", "", "Blocked"},
		{"restrict", "private", "", "Blocked"},
		{"handoff", "", report, "Reassess"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := publicationChange(tc.name, api, info, "", tc.visibility, tc.replacement)
			next, changes, issues := proposal(live, live, c)
			out := doc{"changes": changes, "issues": issues}
			decisionImpact(out, live, next)
			consumers := []string{"Application/billing#api", "Application/returns#api"}
			var got []string
			for _, row := range out["impact"].([]doc) {
				if row["status"] == "Changed" {
					continue
				}
				key := str(row["subject"])
				got = append(got, key)
				if row["status"] != tc.status || !reflect.DeepEqual(row["path"], []string{key, info, api}) ||
					row["origin"] != agreementID(c) || row["decision"] != api {
					t.Errorf("incorrect consumer or path: %v", row)
				}
				if tc.replacement != "" && !reflect.DeepEqual(row["afterPath"], []string{key, info, report}) {
					t.Errorf("missing new publisher: %v", row)
				}
			}
			if !slices.Equal(got, consumers) || len(out["exposure"].([]doc)) != 0 {
				t.Fatalf("architectural consumers %v, technical exposure %v", got, out["exposure"])
			}
			if tc.status == "Blocked" {
				if len(issues) != 2 || !strings.Contains(issues[0], info) {
					t.Fatalf("expected two release blockers: %v", issues)
				}
			} else if len(issues) > 0 {
				t.Fatalf("replacement is reviewable: %v", issues)
			}
		})
	}
	if !reflect.DeepEqual(initial, raw(live)) {
		t.Fatal("preview changed production")
	}
}

func TestDecisionInformationBoundaries(t *testing.T) {
	const api, report, info = "Application/orders#api", "Application/orders#reporting", "Information/order-created"
	live := decisionSeed(sample(t)).Current
	// Internal access survives a private publication. A steward is not a
	// substitute publisher, and a consumer may retire its input independently.
	live.logical(report)["consumes"] = []any{info}
	live.logical("Application/orders#ledger")["manages"] = []any{doc{"information": info, "visibility": "enterprise"}}
	restrict := publicationChange("restrict", api, info, "", "private", "")
	const billing, returns = "Application/billing#api", "Application/returns#api"
	spec := obj(restrict["specification"])
	spec["scopes"] = []any{api, returns}
	obj(obj(spec["target"])["logical"])[returns] = doc{"consumes": []any{doc{"information": info, "remove": true}}}
	next, changes, issues := proposal(live, live, restrict)
	if len(issues) != 1 || !strings.Contains(issues[0], billing) || !strings.Contains(issues[0], "private") {
		t.Fatal(issues)
	}
	category, path := roadmapPath("Application/billing", restrict, changes, live, next)
	if category != "Provider" || !slices.Equal(path, []string{"Application/billing", billing, info, api}) {
		t.Fatalf("missing provider from Billing roadmap: %s %v", category, path)
	}
	// Another Contract can supply the replacement, in either order.
	publish := publicationChange("publish", report, info, "", "external", "")
	choices := map[string]roadmapChoice{
		"restrict": {restrict, live, live}, "publish": {publish, live, live},
	}
	if rows := combinedRoadmap(live, choices, []string{"publish"})["impact"].([]doc); len(rows) != 1 || rows[0]["status"] != "Changed" {
		t.Fatal("adding an alternative moved a consumer", rows)
	}
	for range 2 {
		combined := combinedRoadmap(live, choices, []string{"restrict", "publish"})
		rows := combined["impact"].([]doc)
		if len(combined["issues"].([]string)) != 0 || len(rows) != 4 || rows[3]["status"] != "Reassess" || rows[3]["subject"] != billing {
			t.Fatalf("failed to resolve the combined state: %v %v", combined["issues"], rows)
		}
		choices["restrict"], choices["publish"] = choices["publish"], choices["restrict"]
	}
}

func TestDecisionInformationHandoffReviews(t *testing.T) {
	const publisher, api = "Application/transaction#publisher", "Application/transaction#api"
	const info, via = "Information/transaction-completed", "Platform/enterprise-messaging#stream"
	seed := decisionSeed(sample(t))
	live := seed.Current
	c := publicationChange("handoff", publisher, info, via, "", api)
	next, changes, issues := proposal(live, live, c)
	if len(issues) != 0 {
		t.Fatal(issues)
	}
	out := doc{"changes": changes, "issues": issues}
	enrichDecision(out, []decisionRevision{seed}, live, next, c, false)
	reviews := out["reviews"].([]doc)
	if len(reviews) != 1 || reviews[0]["review"] != "Contract/initial-architecture/0#settlement-delivery" {
		t.Fatalf("only Settlement delivery needs review: %v", reviews)
	}
	for state, want := range map[string]string{"agreed": publisher, "current": publisher, "proposed": api} {
		inputs := list(obj(reviews[0][state])["information"])
		if len(inputs) != 1 || !reflect.DeepEqual(obj(inputs[0])["publishers"], []string{want}) {
			t.Fatalf("%s: %v", state, inputs)
		}
	}
	// The new publisher no longer specifies how to reach the same channel.
	logical := obj(obj(obj(c["specification"])["target"])["logical"])
	offer := obj(list(obj(logical[api])["produces"])[0])
	delete(offer, "via")
	next, changes, issues = proposal(live, live, c)
	rows := informationImpact(live, next, changes)
	if len(issues) != 0 || len(rows) != 1 || rows[0]["status"] != "Unknown" {
		t.Fatalf("unconfirmed channel should remain unknown: %v %v", issues, rows)
	}
}

func TestDecisionFraudDetection(t *testing.T) {
	const fraud = "Application/transaction#fraud"
	const order, api = "Information/order-created", "Application/orders#api"
	const stream = "Platform/enterprise-messaging#stream"
	seed := decisionSeed(sample(t))
	live := seed.Current
	data, err := os.ReadFile("testdata/fraud-detection.yaml")
	if err != nil {
		t.Fatal(err)
	}
	spec, err := parseDefinition(string(data))
	if err != nil {
		t.Fatal(err)
	}
	c := doc{"kind": "Contract", "id": "fraud-detection", "name": "Fraud Detection", "version": "1", "specification": spec}
	target, _, issues := proposal(live, live, c)
	if len(issues) > 0 {
		t.Fatal(issues)
	}
	inputs := publications(target)
	if !slices.Equal(inputs.supply(informationInput{fraud, order, ""}).publishers, []string{api}) ||
		!slices.Equal(inputs.supply(informationInput{fraud, "Information/transaction-completed", stream}).publishers, []string{"Application/transaction#publisher"}) {
		t.Fatal("missing logical publication")
	}
	links := effectiveBindings(target)
	if links[fraud+"|hosting"]["to"] != "Platform/enterprise-compute#kubernetes" ||
		links[fraud+"|"+stream+"/subscribe"]["access"] != "subscribe" || len(decisionNeeds(target, fraud)) != 1 {
		t.Fatal("expected shared hosting and one stream subscription, with no inferred Order Created transport")
	}
	// Evaluate the same restriction both alongside onboarding and after it.
	private := publicationChange("restrict", api, order, "", "private", "")
	choices := map[string]roadmapChoice{"onboard": {c, live, live}, "restrict": {private, live, live}}
	out := combinedRoadmap(live, choices, []string{"onboard", "restrict"})
	check := func(out doc, status string, existing bool) {
		t.Helper()
		for _, row := range out["impact"].([]doc) {
			if row["subject"] == fraud && row["information"] == order && row["status"] == status && (row["beforePath"] != nil) == existing {
				return
			}
		}
		t.Fatalf("expected %s for Fraud Detection: %v", status, out["impact"])
	}
	check(out, "Blocked", false)
	if len(out["issues"].([]string)) != 3 {
		t.Fatal(out["issues"])
	}
	c["lifecycle"] = doc{"status": "Released"}
	history := []decisionRevision{seed, {Sequence: 2, Contract: c, Current: target}}
	handoff := publicationChange("handoff", api, order, "", "", "Application/orders#reporting")
	for _, change := range []doc{private, handoff, decisionExample("messaging-subscription-loss")} {
		next, changes, issues := proposal(target, target, change)
		out := doc{"changes": changes, "issues": issues}
		enrichDecision(out, history, target, next, change, false)
		switch change["id"] {
		case "restrict":
			check(out, "Blocked", true)
		case "handoff":
			check(out, "Reassess", true)
			reviews := out["reviews"].([]doc)
			if len(issues) != 0 || len(reviews) != 1 || reviews[0]["review"] != agreementID(c)+"#fraud-screening" {
				t.Fatal(issues, reviews)
			}
		default:
			if len(issues) != 2 || !strings.Contains(strings.Join(issues, " "), fraud) ||
				!strings.Contains(strings.Join(issues, " "), "Application/settlement#processor") {
				t.Fatal("subscription loss should block only Fraud Detection and Settlement", issues)
			}
		}
	}

	// Explore an explicit Operations handoff in memory only. The live
	// catalog has no Fraud Alert definition, so the first preview omits it.
	const alert, triage = "Information/fraud-alert", "Application/operations#triage"
	target.Records[alert] = doc{"kind": "Information", "id": "fraud-alert", "name": "Fraud Alert",
		"metadata": doc{"classification": "Event"}, "specification": doc{}}
	alerts := publicationChange("fraud-alerts", fraud, alert, stream, "enterprise", "")
	alertSpec := obj(alerts["specification"])
	alertSpec["scopes"] = []any{fraud, triage}
	delta := obj(alertSpec["target"])
	obj(delta["logical"])[triage] = doc{"name": "Fraud Review", "consumes": []any{doc{"information": alert, "via": stream}}}
	delta["bindings"] = []any{doc{"from": triage, "to": "Blueprint/private-worker/2.0.0"}}
	shared, _, issues := proposal(target, target, alerts)
	bindings := effectiveBindings(shared)
	if len(issues) != 0 || bindings[fraud+"|"+stream+"/publish"]["access"] != "publish" ||
		bindings[triage+"|"+stream+"/subscribe"]["access"] != "subscribe" {
		t.Fatalf("alert delivery is missing: %v", issues)
	}
	restrict := publicationChange("private-alert", fraud, alert, stream, "private", "")
	if _, _, issues := proposal(shared, shared, restrict); len(issues) != 1 || !strings.Contains(issues[0], triage) {
		t.Fatal("Operations must lose access to a private alert even on a shared stream", issues)
	}
}
