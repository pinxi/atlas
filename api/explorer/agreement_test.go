package main

import "testing"

func TestAgreementExternalDecisions(t *testing.T) {
	c := sample(t)
	e := c["Contract/orders-data-modernization/1.0.0"]
	status := func() any { return eligibility(c, nil, e.Key())["approvalStatus"] }
	for _, id := range []string{"AP-01", "AP-02"} {
		if status() != "Not reviewed" {
			t.Fatal("missing agreement approval was ignored")
		}
		if err := appendReview(e, doc{"collection": "approvals", "entry": doc{"reference": "test", "requirement": id, "decision": "Approved"}}); err != nil {
			t.Fatal(err)
		}
	}
	if status() != "Approved" {
		t.Fatal("acceptance should be independent from agreement approval")
	}
	if err := appendReview(e, doc{"collection": "evidence", "entry": doc{"reference": "trace", "requirement": "AC-04", "result": "Passed"}}); err == nil {
		t.Fatal("accepted criterion as evidence obligation")
	}
	if err := appendReview(e, doc{"collection": "evidence", "entry": doc{"reference": "trace", "requirement": "ER-03", "result": "Passed"}}); err != nil {
		t.Fatal(err)
	}
	obj(e.Specification["scope"])["objective"] = "Changed"
	if status() != "Not reviewed" || len(list(e.Governance["evidence"])) != 1 {
		t.Fatal("draft edits must retain evidence without inheriting sign-off")
	}
}

func TestAgreementClauses(t *testing.T) {
	c := sample(t)
	e := c["Contract/orders-data-modernization/1.0.0"]
	if e == nil {
		t.Fatal("missing Orders agreement")
	}
	e.Lifecycle["status"] = "Proposed"
	if err := validateAgreement(c, e); err != nil {
		t.Fatal(err)
	}
	s := e.Specification
	cases := []struct {
		name    string
		row     doc
		field   string
		value   any
		draftOK bool
	}{
		{"scope must stay minimal", obj(s["scope"]), "changes", []any{}, false},
		{"resolve capabilities", obj(s["scope"]), "capabilities", []any{"Capability/order-processing/latest"}, false},
		{"respect exclusions", obj(list(obj(s["scope"])["exclusions"])[0]), "subject", "Application/orders#db", false},
		{"ambiguous selector", obj(list(s["mappings"])[0]), "from", []any{"Application/orders#db"}, false},
		{"outside boundary", obj(list(s["mappings"])[0]), "subject", "Application/billing#api", false},
		{"missing embedded component", obj(list(s["mappings"])[0]), "subject", "Application/orders#unknown", false},
		{"binding must match both states", obj(obj(list(s["mappings"])[3])["relationship"]), "input", "bucket", false},
		{"introduction already present", obj(list(s["mappings"])[0]), "disposition", "introduce", false},
		{"invalid mapping link", obj(list(s["requirements"])[0]), "mappings", []any{"C01"}, false},
		{"misplaced criteria", s, "acceptanceCriteria", []any{}, false},
		{"global duplicate ID", obj(list(s["testing"])[0]), "id", "AC-01", false},
		{"unknown criterion", obj(list(s["testing"])[0]), "criteria", []any{"missing"}, false},
		{"unknown test", obj(list(s["evidenceRequirements"])[0]), "tests", []any{"AC-01"}, false},
		{"unknown requirement", obj(list(s["approvalRequirements"])[1]), "requirements", []any{"AC-01"}, false},
		{"missing evidence coverage", s, "evidenceRequirements", list(s["evidenceRequirements"])[1:], true},
		{"missing acceptance coverage", s, "approvalRequirements", list(s["approvalRequirements"])[:4], true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			old, had := tc.row[tc.field]
			tc.row[tc.field] = tc.value
			defer func() {
				if had {
					tc.row[tc.field] = old
				} else {
					delete(tc.row, tc.field)
				}
			}()
			for _, status := range []string{"Proposed", "Draft"} {
				e.Lifecycle["status"] = status
				err := validateAgreement(c, e)
				if (err == nil) != (tc.draftOK && status == "Draft") {
					t.Fatalf("unexpected %s validation: %v", status, err)
				}
			}
		})
	}
}

func TestAgreementMappingCardinality(t *testing.T) {
	c := sample(t)
	s := &Entity{Specification: obj(list(c["Contract/orders/1.0.0"].Specification["states"])[2])}
	one := []string{"Application/orders#api"}
	many := []string{"Application/orders#db", "Application/orders#batch"}
	for _, tc := range []struct {
		from, to []string
		valid    bool
	}{
		{one, many, true}, {many, one, true}, {many, many, false}, {one, nil, false}, {nil, one, false},
	} {
		m := agreementMapping{ID: "M01", Disposition: "replace", From: tc.from, To: tc.to}
		if err := c.checkMapping(m, s, s, nil); (err == nil) != tc.valid {
			t.Fatalf("mapping %v to %v: %v", tc.from, tc.to, err)
		}
	}
}

func TestTransitionCoverage(t *testing.T) {
	c := sample(t)
	count := 0
	for _, e := range c {
		if e.Kind != "Contract" || e.Lifecycle["supersededBy"] != nil || e.Lifecycle["status"] == "Archived" {
			continue
		}
		if err := transitionReadiness(c, e); err != nil {
			t.Errorf("%s: %v", e.Key(), err)
		}
		if len(list(e.Specification["states"])) < 2 {
			continue
		}
		count++
		data := authored(e.Specification)
		parsed, err := parseDefinition(render(data))
		if err != nil || string(raw(data)) != string(raw(parsed)) {
			t.Errorf("round trip %s: %v", e.Key(), err)
		}
		delete(e.Specification, "scope")
		if transitionReadiness(c, e) == nil {
			t.Errorf("accepted missing scope %s", e.Key())
		}
	}
	if count != 18 {
		t.Fatal(count)
	}
}
