package main

import (
	"bytes"
	"strings"
	"testing"
)

func connection(t *testing.T, state doc, from, to string) doc {
	t.Helper()
	var found doc
	for _, v := range list(state["connectivity"]) {
		r := obj(v)
		if r["from"] == from && r["to"] == to {
			if found != nil {
				t.Fatalf("duplicate %s → %s", from, to)
			}
			found = r
		}
	}
	return found
}

func TestEffectiveConnectivity(t *testing.T) {
	c := sample(t)
	key := "Contract/banking/1.0.0"
	authoredRecord := raw(c[key])
	effective, err := c.resolve(key)
	if err != nil {
		t.Fatal(err)
	}
	contract := &Entity{Specification: effective.Specification}
	p2, p3 := contractState(contract, "p2", ""), contractState(contract, "p3", "")
	if old := connection(t, p2, "transaction-api", "transaction-db"); old["port"] != float64(5432) || obj(old["evidence"])["product"] != "Product/postgresql/1.0.0" {
		t.Fatal("P2 must retain the on-premises endpoint")
	}
	for _, src := range []string{"transaction-api", "transaction-publisher", "transaction-api-recovery"} {
		dst := "transaction-db"
		if src == "transaction-api-recovery" {
			dst += "-recovery"
		}
		link := connection(t, p3, src, dst)
		if link["origin"] != "derived" || link["protocol"] != "postgresql" || link["transport"] != "tcp" || link["encryption"] != "TLS" || number(link["port"]) != 5432 || obj(link["evidence"])["product"] != "Product/amazon-aurora/1.0.0" {
			t.Fatalf("bad database connection: %v", link)
		}
	}
	if connection(t, p3, "transaction-db-recovery", "transaction-db") != nil {
		t.Fatal("product-managed replication projected as network")
	}
	msk := connection(t, p3, "settlement-worker", "msk")
	if msk["origin"] != "augmented" || msk["authentication"] != "IAM" || number(msk["port"]) != 9098 {
		t.Fatal(msk)
	}
	if connection(t, p3, "apigee", "transaction-api")["origin"] != "declared" {
		t.Fatal("explicit ingress lost")
	}
	if connection(t, p3, "transaction-publisher", "settlement-worker") != nil {
		t.Fatal("functional flow projected as connectivity")
	}
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	count := 0
	for _, edge := range p.edges {
		if edge.From == key+"#p3/transaction-api" && edge.Relationship == "CONNECTS_TO" {
			count++
			if edge.Properties["product"] != "Product/amazon-aurora/1.0.0" || edge.Properties["connectivityOrigin"] != "derived" {
				t.Fatal(edge)
			}
		}
	}
	if count != 1 || !bytes.Equal(authoredRecord, raw(c[key])) {
		t.Fatal("projection or record mutation")
	}
}

func TestNetworkOverrides(t *testing.T) {
	c := sample(t)
	key := "Contract/banking/1.0.0"
	s := contractState(c[key], "p3", "")
	for _, v := range list(s["implementations"]) {
		if obj(v)["id"] == "msk" {
			obj(obj(v)["configuration"])["port"] = float64(9099)
		}
	}
	for _, v := range list(s["bindings"]) {
		if obj(v)["from"] == "transaction-api" {
			obj(v)["properties"] = doc{"connectivity": doc{"network": "private"}}
		}
	}
	eff, err := c.resolve(key)
	if err != nil {
		t.Fatal(err)
	}
	view := &Entity{Specification: eff.Specification}
	p3 := contractState(view, "p3", "")
	for _, src := range []string{"transaction-publisher", "settlement-worker"} {
		if number(connection(t, p3, src, "msk")["port"]) != 9099 {
			t.Fatal("override not propagated")
		}
	}
	if number(connection(t, contractState(view, "p2", ""), "settlement-worker", "msk")["port"]) != 9098 {
		t.Fatal("override escaped state")
	}
	if connection(t, p3, "transaction-api", "transaction-db")["network"] != "private" {
		t.Fatal("missing constraint")
	}
	connection(t, s, "settlement-worker", "msk")["port"] = float64(8888)
	if _, err = c.resolve(key); err == nil {
		t.Fatal("conflict accepted")
	}
	bp := c["Blueprint/regional-ha/1.1.2"]
	if _, err = configured(bp.Key(), bp.Specification, doc{"readers": float64(6)}, nil, "", ""); err == nil {
		t.Fatal("out-of-bounds reader count accepted")
	}
}

func TestBlueprintContributionEvidence(t *testing.T) {
	c := sample(t)
	bp := c["Blueprint/aurora-postgresql/1.0.0"]
	impl := obj(list(bp.Specification["implements"])[0])
	impl["capability"] = "Capability/auto-scaling/1.0.0"
	if _, err := c.projection(); err == nil || !strings.Contains(err.Error(), "does not support") {
		t.Fatalf("contradictory contribution: %v", err)
	}
}
