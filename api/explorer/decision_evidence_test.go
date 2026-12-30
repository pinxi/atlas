package main

import (
	"bytes"
	"net/url"
	"strings"
	"testing"
)

func TestDecisionEvidence(t *testing.T) {
	h, err := initialDecisions(sample(t))
	if err != nil {
		t.Fatal(err)
	}
	before := raw(h)
	read := func(subject, contract string) (doc, doc) {
		t.Helper()
		d, problem := decisionEvidence(h, subject, contract)
		if problem != "" || d["sequence"] != len(h) || d["subject"] != subject {
			t.Fatalf("%s: %s", subject, problem)
		}
		return obj(d["current"]), obj(d["comparison"])
	}
	check := func(view doc, expected ...string) {
		t.Helper()
		sources := view["sources"].(map[string]string)
		for _, p := range view["paths"].([]doc) {
			if p["subject"] != expected[0] || p["product"] != expected[len(expected)-1] {
				continue
			}
			steps := p["steps"].([]doc)
			if len(steps) != len(expected)-1 || sources[str(p["owner"])] == "" {
				t.Fatal(p)
			}
			for i, e := range steps {
				if e["from"] != expected[i] || e["to"] != expected[i+1] || sources[expected[i]] == "" || sources[expected[i+1]] == "" {
					t.Fatal(e)
				}
				if e["type"] == "BINDS_TO" && !strings.HasPrefix(sources[str(obj(e["properties"])["origin"])], "#entities/Contracts/") {
					t.Fatal(e)
				}
			}
			return
		}
		t.Fatalf("missing path %v in %v", expected, view["paths"])
	}
	const ledger, db, aurora, replace = "Application/orders#ledger", "Platform/enterprise-database#relational", "Product/amazon-aurora", "Contract/enterprise-database-rds/1"
	live, proposed := read(aurora, replace)
	check(live, ledger, db, "Blueprint/managed-aurora/2.0.0", aurora)
	if proposed["status"] != "Assess" || proposed["contract"] != replace || strings.Contains(string(raw(proposed["paths"])), ledger) {
		t.Fatal(proposed)
	}
	orders, rds := read("Application/orders", replace)
	if strings.Contains(string(raw(orders["paths"])), "Application/billing#ledger") {
		t.Fatal("Orders inherited another tenant's implementation")
	}
	link := orders["sources"].(map[string]string)[ledger]
	graph, err := url.Parse(strings.TrimPrefix(link, "#"))
	if err != nil || graph.Path != "data/graph" || graph.Query().Get("select") != ledger || graph.Query().Get("key") != ledger {
		t.Fatalf("Wrong ledger link %v", link)
	}
	check(rds, ledger, db, "Blueprint/managed-rds/2.0.0", "Product/amazon-rds")
	_, released := read("Product/memgraph", "Contract/atlas-foundation/1")
	check(released, "Application/atlas#graph", "Blueprint/graph-projection/1.0.0", "Product/memgraph")
	if released["status"] != "Released" || released["sequence"] != 6 {
		t.Fatal(released)
	}
	_, prior := read("Product/memgraph", "Contract/initial-architecture/0")
	if strings.Contains(string(raw(prior["paths"])), "Application/atlas#graph") {
		t.Fatal("current selection leaked into release")
	}
	stream, loss := read("Platform/enterprise-messaging", "Contract/messaging-subscription-loss/1")
	if len(stream["connections"].([]doc)) == 0 || !strings.Contains(string(raw(loss["issues"])), "Application/settlement#processor") {
		t.Fatal(loss)
	}
	if !bytes.Equal(before, raw(h)) {
		t.Fatal("evidence changed journal")
	}
	if _, issue := decisionEvidence(h, "Application/nonexistent", ""); issue == "" {
		t.Fatal("unknown subject")
	}
	if _, issue := decisionEvidence(h, ledger, "Contract/not-found/1"); issue == "" {
		t.Fatal("unknown comparison")
	}
	// A direct Product inclusion cannot hide another route through a queried Blueprint.
	const variant = "Blueprint/managed-aurora/1.0.0"
	a := h[len(h)-1].Current
	a.logical("Blueprint/managed-aurora/2.0.0")["includes"] = []any{aurora, variant}
	via, _ := read(variant, "")
	check(via, ledger, db, "Blueprint/managed-aurora/2.0.0", variant, aurora)
	delete(h[len(h)-1].Current.Implementations, db)
	incomplete, _ := read(ledger, "")
	if len(incomplete["paths"].([]doc)) > 0 || len(incomplete["gaps"].([]string)) == 0 {
		t.Fatal(incomplete)
	}
}
