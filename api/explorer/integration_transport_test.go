package main

import "testing"

func TestEcommerceTransportChanges(t *testing.T) {
	c := sample(t)
	contract := c["Contract/ecommerce/1.0.0"]
	change := c.scenario(contract, "p2", "p3")
	ids := map[string]bool{}
	for _, v := range change["changes"].([]doc) {
		ids[str(v["id"])] = true
	}
	if !ids["representations-order-created"] || !ids["incorporated-orders"] || len(change["changes"].([]doc)) != 8 {
		t.Fatalf("expected a single named event transport and incorporated Orders changes, got %v", ids)
	}
	state, err := c.effective(contract.Key())
	if err != nil {
		t.Fatal(err)
	}
	target := contractState(&Entity{Specification: state.Specification}, "p3", "")
	clients := map[string]bool{}
	for _, v := range list(target["bindings"]) {
		row := obj(v)
		if row["representation"] == "order-created" {
			clients[str(row["from"])] = true
		}
	}
	if len(clients) != 2 || !clients["orders-api"] || !clients["billing-api"] {
		t.Fatalf("wrong event participants %v", clients)
	}
}
