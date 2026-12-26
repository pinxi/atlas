package main

import (
	"strings"
	"testing"
)

func TestInferBinding(t *testing.T) {
	source := doc{"interfaces": doc{"inputs": doc{"events": doc{"type": "eventStream", "operation": "publish"}}}}
	outputs := doc{"events": doc{"type": "eventStream"}, "other": doc{"type": "arn"}}
	target := doc{"interfaces": doc{"outputs": outputs}}
	original := doc{"input": "events", "from": "publisher", "to": "topic"}
	b, err := resolveBinding(original, source, target)
	if err != nil || b["output"] != "events" || obj(b["properties"])["operation"] != "publish" || original["output"] != nil || original["properties"] != nil {
		t.Fatal(b, err)
	}
	original["properties"] = doc{"operation": "subscribe"}
	if _, err := resolveBinding(original, source, target); err == nil {
		t.Fatal("accepted conflicting operation")
	}
	delete(original, "properties")
	outputs["alsoEvents"] = outputs["events"]
	if _, err := resolveBinding(original, source, target); err == nil || !strings.Contains(err.Error(), "ambiguous") {
		t.Fatal(err)
	}
	original["output"] = "alsoEvents"
	if _, err := resolveBinding(original, source, target); err != nil {
		t.Fatal(err)
	}
	delete(original, "output")
	delete(outputs, "alsoEvents")
	delete(outputs, "events")
	if _, err := resolveBinding(original, source, target); err == nil {
		t.Fatal("accepted missing compatible interface")
	}
}

func TestInferredOutputStaysPinned(t *testing.T) {
	c := sample(t)
	e := &Entity{Kind: "Contract", ID: "selection", Version: "1.0.0", Specification: doc{"declarations": []any{
		doc{"id": "p1", "implementations": []any{doc{"id": "api", "blueprint": "Blueprint/public-api/1.0.0"}, doc{"id": "db", "blueprint": "Blueprint/managed-cache/1.0.0"}},
			"bindings": []any{doc{"from": "api", "input": "database", "to": "db"}}},
		doc{"id": "p2", "basedOn": "p1", "implementations": []any{doc{"id": "db", "blueprint": "Blueprint/regional-ha/1.1.2"}}},
	}}}
	if err := c.resolveComposition(e); err != nil {
		t.Fatal(err)
	}
	if issues := list(obj(e.Specification["findings"])["p2"]); len(issues) != 1 || !strings.Contains(str(issues[0]), "missing output endpoint") {
		t.Fatal(issues)
	}
}

func TestBankingBindingResolution(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	projection, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range list(authored(e.Specification)["states"]) {
		state := obj(v)
		if state["providerStates"] != nil || state["externalReferences"] != nil {
			t.Fatal("redundant provider selection")
		}
		for _, edge := range list(state["bindings"]) {
			b := obj(edge)
			if (b["input"] == "subscribeEvents" || b["input"] == "publishEvents") && (b["output"] != nil || obj(b["properties"])["operation"] != nil) {
				t.Fatal("materialized choices leaked to authored binding", b)
			}
		}
	}
	for state, group := range map[string]string{"p2": "settlement-v1", "p3": "settlement-v1", "p4": "settlement-v2"} {
		materialized := contractState(e, state, "")
		if len(refs(materialized["externalReferences"])) != 2 || len(obj(materialized["providerEvidence"])) != 2 {
			t.Fatal("missing provider evidence", state)
		}
		prefix := e.Key() + "#" + state + "/"
		edges := map[string]doc{}
		for _, edge := range projection.edges {
			if edge.Relationship == "BINDS_TO" && strings.HasPrefix(edge.From, prefix) {
				edges[strings.TrimPrefix(edge.From, prefix)+"."+str(edge.Properties["input"])] = edge.Properties
			}
		}
		publisher := edges["transaction-publisher.publishEvents"]
		subscriber := edges["settlement-worker.subscribeEvents"]
		if publisher["output"] != "events" || publisher["operation"] != "publish" || subscriber["output"] != "events" || subscriber["operation"] != "subscribe" || subscriber["consumerGroup"] != group {
			t.Fatal(state, publisher, subscriber)
		}
		if state != "p2" && (edges["transaction-api-recovery.database"]["activation"] != "afterPromotion" || edges["transaction-db-recovery.replicationSource"]["mode"] != "asynchronous") {
			t.Fatal("lost recovery decisions")
		}
	}
}
