package main

import (
	"bytes"
	"slices"
	"testing"
)

func TestOrderLedgerChoices(t *testing.T) {
	c := sample(t)
	e := c["Contract/orders-database/0.1.0"]
	v, err := c.effective(e.Key())
	if err != nil {
		t.Fatal(err)
	}
	before := raw(authored(e.Specification))
	resolved := &Entity{Specification: v.Specification}
	for _, id := range []string{"S2", "aurora", "rds"} {
		state := contractState(resolved, id, "")
		db := doc{}
		for _, i := range list(state["implementations"]) {
			if obj(i)["id"] == "orders-db" {
				db = obj(i)
			}
		}
		if id == "S2" {
			if db["blueprint"] != "Blueprint/enterprise-oracle/4.3.0" {
				t.Fatal(db)
			}
			continue
		}
		cfg := obj(db["configuration"])
		if db["blueprint"] != "Blueprint/managed-"+id+"/1.0.0" || cfg["engine"] != "postgresql" || cfg["multiAZ"] != true || cfg["dedicatedReader"] != true || cfg["encryptionAtRest"] != true || cfg["encryptionInTransit"] != "TLS" {
			t.Fatal(id, cfg)
		}
		for client, output := range map[string]string{"orders-api": "writer", "orders-batch": "reader"} {
			link := connection(t, state, client, "orders-db")
			if link == nil || link["protocol"] != "postgresql" || link["transport"] != "tcp" || obj(link["evidence"])["output"] != output {
				t.Fatal(id, client, link)
			}
		}
	}
	if !bytes.Equal(before, raw(authored(e.Specification))) {
		t.Fatal("mutated agreement")
	}
	for _, field := range []string{"multiAZ", "engine", "dedicatedReader"} {
		d := *e
		d.Specification = copyState(authored(e.Specification))
		impl := obj(obj(obj(obj(d.Specification["options"])["rds"])["implementations"])["orders-db"])
		impl["configuration"] = doc{field: false}
		if c.resolveComposition(&d) == nil {
			t.Fatal("overrode shared requirement", field)
		}
	}
	obj(obj(obj(e.Specification["target"])["implementations"])["orders-db"])["configuration"] = doc{"dedicatedReader": false}
	if err := c.resolveComposition(e); err == nil {
		if _, err := c.projection(); err == nil {
			t.Fatal("missing reader")
		}
	}
}
func TestTransportComparison(t *testing.T) {
	a := doc{"implementations": []any{doc{"id": "db", "configuration": doc{"engine": "postgresql"}}}, "connectivity": []any{doc{"from": "report", "to": "db", "protocol": "TCP"}}}
	b := copyState(a)
	edge := obj(list(b["connectivity"])[0])
	edge["protocol"] = "postgresql"
	edge["transport"] = "tcp"
	if !bytes.Equal(raw(comparableState(a)), raw(comparableState(b))) {
		t.Fatal("transport alias introduced drift")
	}
}

func TestManagedRecoveryRequest(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	const db = "Application/transaction#db"
	e.Specification["specifies"] = []any{db}
	e.Specification["requirements"] = append(list(e.Specification["requirements"]), doc{"id": "dr", "recoveryFor": db})
	state := contractState(e, "p2", "")
	count := len(list(state["implementations"]))
	for _, v := range list(state["implementations"]) {
		impl := obj(v)
		if impl["id"] == "transaction-db" {
			impl["blueprint"] = "Blueprint/managed-aurora/1.0.0"
			impl["configuration"] = doc{"disasterRecovery": true}
		}
	}
	if _, err := c.effective(e.Key()); err != nil {
		t.Fatal(err)
	}
	if slices.Contains(stateAcceptanceIssues(e, "p2"), "unresolved recovery for "+db) || len(list(state["implementations"])) != count {
		t.Fatal("managed recovery should need no replica selection")
	}
}
