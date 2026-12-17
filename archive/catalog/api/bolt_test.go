package main

import (
	"context"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
	"testing"
)

func TestBolt(t *testing.T) {
	ctx := context.Background()
	d, err := neo4j.NewDriverWithContext("bolt://graph:7687", neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close(ctx)
	s := d.NewSession(ctx, neo4j.SessionConfig{})
	defer s.Close(ctx)
	tx, err := s.BeginTransaction(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	r, err := tx.Run(ctx, "CREATE (a:Probe {id:$id})<-[:USES]-(b:Probe {id:'client'}) WITH a MATCH p=(a)<-[:USES*1..3]-(c) RETURN [n IN nodes(p) | n.id]", map[string]any{"id": "provider"})
	if err != nil {
		t.Fatal(err)
	}
	one, err := r.Single(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if one.Values[0].([]any)[1] != "client" {
		t.Fatal(one)
	}
}
