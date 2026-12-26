package main

import (
	"slices"
	"testing"
)

func TestBlueprintProposals(t *testing.T) {
	c := sample(t)
	graph, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ platform, id, base, subject, bp string }{
		{"ecommerce/1.1.0", "orders-rds", "S3", "orders-db", "rds-postgresql-multi-az-cluster"},
		{"banking/2.0.0", "banking-gateway", "p3", "transaction-proxy", "api-gateway-private"},
		{"risk/1.0.0", "risk-batch", "S2", "engine", "batch-memory-job"},
		{"erp/1.0.0", "erp-fargate", "S2", "app", "fargate-private-service"},
	} {
		t.Run(tc.id, func(t *testing.T) {
			ref := tc.id + "/1.0.0"
			e := c["Contract/"+ref]
			if e == nil || e.Lifecycle["status"] != "Draft" || e.Lifecycle["current"] != false {
				t.Fatal("expected independent draft")
			}
			if issues := list(obj(e.Specification["findings"])["target"]); len(issues) != 0 {
				t.Error(issues)
			}
			if !slices.ContainsFunc(c.roadmap(c["Platform/"+tc.platform]), func(row doc) bool {
				return row["contract"] == ref && row["title"] == e.Name && row["from"] == tc.base && row["to"] == "target" && len(row["changes"].([]doc)) > 0
			}) {
				t.Error("missing proposal from platform roadmap")
			}
			if !slices.ContainsFunc(graph.edges, func(edge Edge) bool {
				return edge.From == e.Key()+"#target/"+tc.subject && edge.Relationship == "REQUIRES" && edge.To == "Blueprint/"+tc.bp+"/1.0.0"
			}) {
				t.Error("target missing blueprint")
			}
			state := contractState(e, "target", "")
			if tc.id == "risk-batch" || tc.id == "erp-fargate" {
				if len(refs(state["requires"])) > 0 || len(refs(state["externalReferences"])) > 0 {
					t.Error("obsolete Kubernetes dependency")
				}
			}
			if tc.id == "banking-gateway" && !slices.Equal(refs(state["requires"]), []string{"Contract/enterprise-messaging/1.0.0#p1"}) {
				t.Error("expected messaging only")
			}
			if tc.id == "orders-rds" {
				for source, output := range map[string]string{"orders-api": "writer", "orders-batch": "reader"} {
					if !slices.ContainsFunc(list(state["bindings"]), func(v any) bool {
						b := obj(v)
						return b["from"] == source && b["to"] == "orders-db" && b["output"] == output
					}) {
						t.Error(source, output)
					}
				}
			}
		})
	}
}
