package main

import (
	"slices"
	"strings"
	"testing"
)

func TestTransactionRecordResponsibility(t *testing.T) {
	c := sample(t)
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	ledger := "Application/transaction/1.0.0#db"
	state := "Contract/banking/1.0.0#"
	want := map[string]string{
		ledger:                               "authoritative",
		state + "p2/transaction-db":          "authoritative",
		state + "p3/transaction-db":          "authoritative",
		state + "p3/transaction-db-recovery": "recovery",
	}
	for _, edge := range p.edges {
		if edge.Relationship != "BINDS_TO" || edge.From != "InformationObject/transaction-record/1.0.0" {
			continue
		}
		if edge.To == state+"p2/transaction-db-recovery" {
			t.Fatal("recovery leaked into P2")
		}
		if role, ok := want[edge.To]; ok && edge.Properties["role"] == role {
			delete(want, edge.To)
		}
	}
	if len(want) > 0 {
		t.Fatalf("missing ledger responsibilities %v", want)
	}
}

func TestRepresentationAlignment(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/1.0.0"]
	s := contractState(e, "p3", "")
	const event = "InformationObject/transaction-completed/2.0.0"
	var rep, publisher doc
	for _, item := range list(s["representations"]) {
		if obj(item)["object"] == event {
			rep = obj(item)
			rep["id"] = "test-topic"
			rep["role"] = "transport"
			rep["configuration"] = doc{"topic": "transactions", "partitions": 12}
		}
	}
	for _, item := range list(s["bindings"]) {
		b := obj(item)
		if b["to"] == "msk" {
			b["representation"] = "test-topic"
			if b["from"] == "transaction-publisher" {
				publisher = b
				b["properties"] = doc{}
			}
		}
	}
	if publisher == nil || rep == nil {
		t.Fatal("missing MSK fixture")
	}
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	scope := e.Key() + "#p3"
	var hosts, clients int
	for _, edge := range p.edges {
		props := edge.Properties
		if props["scope"] != scope || edge.Relationship != "BINDS_TO" || props["representation"] != "test-topic" {
			continue
		}
		if edge.To != scope+"/msk" {
			t.Fatal(edge)
		}
		if edge.From == event {
			hosts++
			if props["topic"] != "transactions" || number(props["partitions"]) != 12 || props["role"] != "transport" {
				t.Fatal(edge)
			}
		} else {
			clients++
			if props["topic"] != nil || props["partitions"] != nil {
				t.Fatal(edge)
			}
		}
	}
	if hosts != 1 || clients != 2 {
		t.Fatalf("got %d representations and %d bindings", hosts, clients)
	}
	for _, tc := range []struct {
		name   string
		target doc
		field  string
		value  any
		want   string
	}{
		{"unknown id", publisher, "representation", "unknown", "unknown representation"},
		{"invalid id", rep, "id", "bad/id", "representation id"},
		{"wrong host", rep, "implementation", "cache", "unknown representation"},
		{"no topic", rep, "configuration", doc{}, "duplicate topic"},
		{"zero", rep, "configuration", doc{"topic": "x", "partitions": 0}, "positive integer"},
		{"fraction", rep, "configuration", doc{"topic": "x", "partitions": 1.5}, "positive integer"},
		{"copy", publisher, "properties", doc{"value": "transactions"}, "instead of the binding"},
		{"non-replication", publisher, "properties", doc{"mode": "asynchronous"}, "replication mode"},
		{"duplicate id", s, "representations", append(slices.Clip(list(s["representations"])), doc{"id": "test-topic", "object": event, "implementation": "cache", "role": "exchange"}), "duplicate representation id"},
		{"duplicate topic", s, "representations", append(slices.Clip(list(s["representations"])), doc{"id": "second", "object": "InformationObject/transaction-record/1.0.0", "implementation": "msk", "role": "transport", "configuration": doc{"topic": "transactions"}}), "duplicate topic"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			prev := tc.target[tc.field]
			tc.target[tc.field] = tc.value
			defer func() { tc.target[tc.field] = prev }()
			if _, err := c.projection(); err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("expected %s, got %v", tc.want, err)
			}
		})
	}
}
