package main

import (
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
	history, err := initialDecisions(sample(t))
	if err != nil {
		t.Fatal(err)
	}
	const (
		api        = "Application/fraud#api"
		monitor    = "Application/fraud#monitor"
		orders     = "Application/orders#api"
		review     = "Application/orders#review"
		triage     = "Application/operations#triage"
		stream     = "Platform/enterprise-messaging#stream"
		order      = "Information/order-created"
		alert      = "Information/fraud-alert"
		decision   = "Information/fraud-decision"
		assessment = "Capability/fraud-assessment"
	)
	live := history[len(history)-1].Current
	if history[0].Current.Origins["logical:Application/fraud"] != "" ||
		live.Origins["logical:Application/fraud"] != "Contract/fraud-detection-foundation/1" {
		t.Fatal("the registered identity should gain architecture at foundation release")
	}
	origins := map[string]string{}
	for _, edge := range decisionEdges(live) {
		if edge["type"] == "DEFINES" {
			origins[str(edge["to"])] = str(obj(edge["properties"])["origin"])
		}
	}
	if origins[api] != "Contract/fraud-detection-foundation/1" ||
		origins[orders] != "Contract/initial-architecture/0" ||
		origins[review] != "Contract/orders-fraud-alerts/1" ||
		origins[triage] != "Contract/operations-fraud-alerts/1" {
		t.Fatal("component definitions must retain their introducing agreement", origins)
	}
	if !slices.Contains(refs(live.logical("Platform/banking")["includes"]), "Application/fraud") ||
		slices.Contains(refs(live.logical("Platform/ecommerce")["includes"]), "Application/fraud") ||
		live.logical("Application/transaction#fraud") != nil {
		t.Fatal("Fraud Detection must be independently owned within Commercial Banking")
	}
	graph := publications(live)
	for _, tc := range []struct{ consumer, info, via, provider string }{
		{orders, decision, "", api},
		{orders, "Information/payment-decision", "", "Application/billing#api"},
		{monitor, order, "", orders},
		{monitor, "Information/transaction-completed", stream, "Application/transaction#publisher"},
		{review, alert, stream, monitor},
		{triage, alert, stream, monitor},
	} {
		input := informationInput{tc.consumer, tc.info, tc.via}
		if !graph.inputs[input] || !slices.Equal(graph.supply(input).publishers, []string{tc.provider}) {
			t.Errorf("incorrect publisher for %+v", tc)
		}
	}
	links := effectiveBindings(live)
	for _, tc := range []struct{ from, slot, to, access string }{
		{orders, api, api, "invoke"},
		{orders, "Application/billing#api", "Application/billing#api", "invoke"},
		{api, "hosting", "Application/fraud#hosting", ""},
		{monitor, "hosting", "Application/fraud#hosting", ""},
		{monitor, stream + "/subscribe", stream, "subscribe"},
		{monitor, stream + "/publish", stream, "publish"},
		{review, stream + "/subscribe", stream, "subscribe"},
		{triage, stream + "/subscribe", stream, "subscribe"},
	} {
		link := links[tc.from+"|"+tc.slot]
		if link["to"] != tc.to || str(link["access"]) != tc.access {
			t.Errorf("expected %+v, got %v", tc, link)
		}
	}
	if !slices.Equal(refs(links[orders+"|"+api]["capabilities"]), []string{assessment}) ||
		live.Implementations["Application/fraud#ledger"]["allocation"] != "schema" ||
		live.Implementations["Application/fraud#hosting"]["allocation"] != "namespace" {
		t.Fatal("lost assessment capability, namespace or ledger allocation")
	}
	if len(decisionNeeds(live, monitor)) != 3 || len(decisionNeeds(live, review)) != 1 || len(decisionNeeds(live, triage)) != 1 {
		t.Fatal("unexpected Order Created transport or direct API dependency for alert consumers")
	}
	for input := range graph.inputs {
		if input.consumer == api || input.consumer == orders && input.info == alert {
			t.Fatal("checkout must not depend on a later event", input)
		}
	}

	// Each consumer can adopt the released offering without either of its peers.
	foundation := history[1].Current
	for _, rev := range history[2:] {
		if _, _, issues := proposal(foundation, foundation, rev.Contract); len(issues) > 0 {
			t.Errorf("%s depends on another consumer: %v", agreementID(rev.Contract), issues)
		}
	}
	hideAssessment := doc{"id": "restrict-assessment", "version": "1", "kind": "Contract", "specification": doc{
		"scopes": []any{api}, "target": doc{"logical": doc{api: doc{"performs": []any{doc{"capability": assessment, "visibility": "private"}}}}},
	}}
	privateOrder := publicationChange("private-order", orders, order, "", "private", "")
	base := history[0].Current
	draft := deepDecision(history[1].Contract)
	draft["lifecycle"] = doc{"status": "Assess"}
	choices := map[string]roadmapChoice{"onboard": {draft, base, base}, "restrict": {privateOrder, base, base}}
	combined := combinedRoadmap(base, choices, []string{"onboard", "restrict"})
	if !slices.ContainsFunc(combined["impact"].([]doc), func(row doc) bool {
		return row["subject"] == monitor && row["status"] == "Blocked" && row["beforePath"] == nil && row["information"] == order
	}) {
		t.Fatal("a newly onboarded monitor cannot consume a private order publication")
	}

	before := raw(live)
	for _, tc := range []struct {
		change  doc
		blocked []string
	}{
		{hideAssessment, []string{orders}},
		{publicationChange("private-decision", api, decision, "", "private", ""), []string{orders}},
		{publicationChange("private-alert", monitor, alert, stream, "private", ""), []string{triage, review}},
		{privateOrder, []string{"Application/billing#api", monitor, "Application/returns#api"}},
		{decisionExample("messaging-subscription-loss"), []string{monitor, triage, review, "Application/settlement#processor"}},
		{publicationChange("handoff", orders, order, "", "", "Application/orders#reporting"), nil},
	} {
		t.Run(str(tc.change["id"]), func(t *testing.T) {
			next, changes, issues := proposal(live, live, tc.change)
			out := doc{"changes": changes, "issues": issues}
			enrichDecision(out, history, live, next, tc.change, false)
			var blocked []string
			for _, row := range out["impact"].([]doc) {
				if row["status"] == "Blocked" {
					blocked = append(blocked, str(row["subject"]))
				}
			}
			slices.Sort(blocked)
			if !slices.Equal(blocked, tc.blocked) || len(issues) != len(tc.blocked) {
				t.Errorf("blocked %v, want %v. Issues %v", blocked, tc.blocked, issues)
			}
			if tc.change["id"] == "handoff" {
				reviews := out["reviews"].([]doc)
				if len(reviews) != 1 || reviews[0]["review"] != "Contract/fraud-detection-foundation/1#fraud-monitoring" {
					t.Fatal("publisher handoff should only reopen monitoring", reviews)
				}
			}
			if tc.change["id"] == "messaging-subscription-loss" {
				for _, msg := range issues {
					if !strings.Contains(msg, "subscribe") {
						t.Error(msg)
					}
				}
			}
		})
	}
	if !reflect.DeepEqual(before, raw(live)) {
		t.Fatal("fraud previews mutated production")
	}
}
