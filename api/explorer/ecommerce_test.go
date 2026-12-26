package main

import (
	"slices"
	"testing"
)

func TestEcommerceComposition(t *testing.T) {
	c := sample(t)
	e := c["Contract/ecommerce/1.0.0"]
	for i, id := range []string{"p1", "p2", "p3", "p4", "p5"} {
		state := contractState(e, id, "")
		pins := obj(obj(e.Specification["selections"])[id])
		rev := "1.0.0"
		if i == 4 {
			rev = "1.1.0"
		}
		if len(pins) != 2 || pins["billing"] != "Contract/billing/1.0.0#S1" || pins["orders"] != "Contract/orders/"+rev+"#S"+id[1:] {
			t.Fatal(id, pins)
		}
		if obj(state["metadata"])["members"] != nil {
			t.Fatal("duplicated membership")
		}
		bp := "Blueprint/private-api/1.0.0"
		if i == 4 {
			bp = "Blueprint/private-api/1.1.0"
		}
		for _, v := range list(state["implementations"]) {
			r := obj(v)
			if (r["id"] == "billing-api" && r["blueprint"] != "Blueprint/private-api/1.0.0") || (i > 0 && r["id"] == "orders-api" && r["blueprint"] != bp) {
				t.Fatal(id, r)
			}
		}
		flows := refs(state["workflows"])
		if slices.Contains(flows, "Workflow/place-order/2.1.0") != (i >= 2) || slices.Contains(flows, "Workflow/place-order/1.0.0") != (i < 2) {
			t.Fatal(id, flows)
		}
		direct := list(state["direct"])
		if len(direct) != 1 || (i < 2 && obj(direct[0])["from"] != "Application/orders#batch") {
			t.Fatal(id, "unexpected direct exchange", direct)
		}
		if i >= 2 {
			if obj(obj(obj(e.Specification["origins"])[id])["implementations"])["msk"] != e.Key()+"#p3" {
				t.Fatal(id, "transport origin")
			}
			view, err := c.effective(e.Key())
			if err != nil {
				t.Fatal(err)
			}
			state = contractState(&Entity{Specification: view.Specification}, id, "")
			clients := map[string]bool{}
			for _, v := range list(state["bindings"]) {
				r := obj(v)
				if r["representation"] == "order-created" && r["to"] == "msk" {
					clients[str(r["from"])] = true
				}
			}
			if len(clients) != 2 || !clients["orders-api"] || !clients["billing-api"] {
				t.Fatal(id, clients)
			}
		}
	}
	if slices.Contains(refs(contractState(c["Contract/orders/1.0.0"], "S3", "")["workflows"]), "Workflow/place-order/2.1.0") {
		t.Fatal("platform workflow leaked")
	}
}

func TestEcommerceOrderCreated(t *testing.T) {
	c := sample(t)
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	const platform = "Contract/ecommerce/1.0.0#"
	want := map[string]bool{platform + "p3": true, platform + "p4": true, platform + "p5": true}
	for _, edge := range p.edges {
		if edge.From != "Application/billing/1.0.0#api" || edge.Relationship != "CONSUMES" || edge.To != "InformationObject/order-created/1.0.0" {
			continue
		}
		scope := str(edge.Properties["scope"])
		if !want[scope] || edge.Properties["origin"] != platform+"p3" {
			t.Fatal(edge)
		}
		delete(want, scope)
	}
	if len(want) != 0 {
		t.Fatal("missing scoped consumption", want)
	}
	for _, id := range []string{"p3", "p4", "p5"} {
		state := contractState(c["Contract/ecommerce/1.0.0"], id, "")
		if !slices.ContainsFunc(list(state["bindings"]), func(v any) bool {
			b := obj(v)
			return b["input"] == "payment" && b["output"] == "endpoint" && b["from"] == "orders-api" && b["to"] == "billing-api" && b["representation"] == nil && obj(b["properties"])["value"] == nil
		}) {
			t.Fatal("payment must use the Billing endpoint independently of the event topic", id)
		}
	}
}

func TestEcommerceRoadmap(t *testing.T) {
	c := sample(t)
	pairs := map[string]string{"p2": "p1", "p3": "p2", "p4": "p3", "p5": "p3"}
	for _, item := range c.roadmap(c["Platform/ecommerce/1.1.0"]) {
		if item["contract"] != "ecommerce/1.0.0" {
			continue
		}
		id := str(item["to"])
		if pairs[id] != item["from"] {
			t.Fatal(item["id"])
		}
		delete(pairs, id)
		count := 0
		for _, g := range item["changes"].([]doc) {
			if g["origin"] == "incorporated" {
				count++
				if g["id"] != "incorporated-orders" || g["to"] != "S"+id[1:] {
					t.Fatal(g)
				}
				if id == "p5" && (g["baselineContract"] != "orders/1.0.0" || g["contract"] != "orders/1.1.0") {
					t.Fatal(g)
				}
			}
		}
		if count != 1 || !slices.ContainsFunc(item["overlaps"].([]doc), func(v doc) bool { return v["classification"] == "incorporates" && v["to"] == "S"+id[1:] }) {
			t.Fatal(item["id"], item["overlaps"])
		}
	}
	if len(pairs) > 0 {
		t.Fatal(pairs)
	}
}

func TestEcommerceOptionalSettings(t *testing.T) {
	c := sample(t)
	platform := c.scenario(c["Contract/ecommerce/1.0.0"], "p2", "p3")
	partial := c.scenario(c["Contract/orders-data-modernization/1.0.0"], "baseline", "target")
	if got := overlapKind(platform, partial); got != "related" {
		t.Fatalf("empty vs absent settings caused %s overlap", got)
	}
	const k = "bindings[Application/orders#batch → Application/orders#bucket bucket]"
	obj(partial["differences"].(map[string]doc)[k]["after"])["output"] = "differentOutput"
	if overlapKind(platform, partial) != "conflicting" {
		t.Fatal("different output must conflict")
	}
}

func TestPaymentParticipationByPlatformState(t *testing.T) {
	c := sample(t)
	platform := c["Contract/ecommerce/1.0.0"]
	for _, id := range []string{"p1", "p2", "p3", "p4", "p5"} {
		state := contractState(platform, id, "")
		integrated := id != "p1" && id != "p2"
		payment := slices.ContainsFunc(list(state["bindings"]), func(v any) bool { return obj(v)["input"] == "payment" })
		if payment != integrated {
			t.Fatalf("%s payment binding=%v", id, payment)
		}
		steps := map[string]doc{}
		for _, pin := range refs(state["workflows"]) {
			if c[pin].ID != "place-order" {
				continue
			}
			for _, v := range list(c[pin].Specification["steps"]) {
				s := obj(v)
				steps[str(s["id"])] = s
			}
		}
		if !integrated {
			if len(steps) != 6 || steps["authorize"] != nil {
				t.Fatal(id, steps)
			}
			continue
		}
		auth := steps["authorize"]
		if len(steps) != 9 || auth["performer"] != "Application/billing#api" || !slices.Contains(refs(auth["requires"]), "Capability/payment-processing/1.0.0") {
			t.Fatal(id, auth)
		}
		for _, exchange := range []struct{ from, to, object string }{{"request-payment", "authorize", "payment-request"}, {"authorize", "receive-decision", "payment-decision"}} {
			pin := "InformationObject/" + exchange.object + "/1.0.0"
			if !slices.Contains(refs(steps[exchange.from]["produces"]), pin) || !slices.Contains(refs(steps[exchange.to]["consumes"]), pin) {
				t.Fatal(id, pin)
			}
		}
		if steps["receive-decision"]["performer"] != "Application/orders#api" ||
			len(list(auth["transitions"])) != 1 || obj(list(auth["transitions"])[0])["to"] != "receive-decision" {
			t.Fatal(id, "Billing must return its decision to Orders")
		}
		for name, step := range steps {
			if name != "receive-decision" && slices.Contains(refs(step["consumes"]), "InformationObject/payment-decision/1.0.0") {
				t.Fatal(id, "duplicate decision consumer", name)
			}
		}
		for _, branch := range []struct{ step, condition, target string }{
			{"validate", "invalid", "reject"}, {"validate", "valid", "request-payment"},
			{"receive-decision", "approved", "persist"}, {"receive-decision", "declined", "reject"},
		} {
			if !slices.ContainsFunc(list(steps[branch.step]["transitions"]), func(v any) bool {
				return obj(v)["condition"] == branch.condition && obj(v)["to"] == branch.target
			}) {
				t.Fatal(id, branch)
			}
		}
	}
}
