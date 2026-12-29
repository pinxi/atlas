package main

import (
	"context"
	"encoding/json"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

func TestPersistedGraph(t *testing.T) {
	if os.Getenv("ISOLATED_BLUEPRINT_TEST") != "1" {
		t.Skip("requires isolated restarted stack")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, "postgres://postgres:localdemo@db/postgres?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	driver, err := neo4j.NewDriverWithContext("bolt://graph:7687", neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	defer driver.Close(ctx)
	store := atlasStore{db: db, graph: driver}
	history, err := store.decisionHistory(ctx, fullJournal)
	if err != nil {
		t.Fatal(err)
	}
	head := history[len(history)-1]
	key := "Blueprint/private-api/1.1.0"
	session := driver.NewSession(ctx, neo4j.SessionConfig{})
	defer session.Close(ctx)
	expected := []string{}
	found := false
	for _, edge := range decisionEdges(head.Current) {
		if edge["from"] == key && edge["type"] == "REQUIRES" && edge["to"] == "Policy/workload-security/2" && obj(edge["properties"])["field"] == "inputs.requirements" {
			found = true
		}
		expected = append(expected, string(raw(edge)))
	}
	if !found {
		t.Fatal("draft Blueprint lost its pinned security requirement after restart")
	}
	slices.Sort(expected)
	verify := func() {
		rows, err := session.Run(ctx, "MATCH (s:AtlasDecision)-[r]->(t:AtlasDecision) RETURN s.id,type(r),t.id,r.details", nil)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for rows.Next(ctx) {
			v := rows.Record().Values
			var e doc
			if err := json.Unmarshal([]byte(str(v[3])), &e); err != nil || e["from"] != v[0] || e["to"] != v[2] || e["type"] != v[1] {
				t.Fatalf("edge endpoint mismatch %v", v)
			}
			got = append(got, str(v[3]))
		}
		slices.Sort(got)
		if rows.Err() != nil || !slices.Equal(got, expected) {
			t.Fatalf("projection mismatch: %d/%d %v", len(got), len(expected), rows.Err())
		}
	}
	verify()
	tx, err := session.BeginTransaction(ctx)
	if err != nil {
		t.Fatal(err)
	}
	result, err := tx.Run(ctx, "MATCH (n:AtlasDecision) DETACH DELETE n", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = result.Consume(ctx); err != nil {
		t.Fatal(err)
	}
	if err = tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	verify()
	reset, err := session.Run(ctx, "MATCH (n:AtlasDecision) DETACH DELETE n", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = reset.Consume(ctx); err != nil {
		t.Fatal(err)
	}
	if err = store.projectDecision(ctx, head); err != nil {
		t.Fatal(err)
	}
	verify()
	t.Logf("sequence %d: %d records, %d edges verified", head.Sequence, len(head.Current.Records), len(expected))
}

func TestIndependentSharedAgreements(t *testing.T) {
	c := sample(t)
	other := *c["Contract/banking/1.0.0"]
	other.ID = "banking-independent"
	other.Metadata = doc{"key": other.ID}
	c[other.Key()] = &other
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	q := dataSearch{Entities: entityFilter{ExternalRef: "enterprise-catalog/banking-msk-01"}}
	got, err := q.search(c, p.nodes, p.edges)
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]bool{}
	for _, k := range got.Matches {
		id, _, _ := strings.Cut(k, "#")
		found[id] = true
		if strings.Contains(k, "ecommerce") {
			t.Fatal("same product, different external id", k)
		}
	}
	if !found[other.Key()] || !found["Contract/banking/1.0.0"] {
		t.Fatal(got.Matches)
	}
}
