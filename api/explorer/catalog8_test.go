package main

import (
	"context"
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
	var err error
	db, err = pgxpool.New(ctx, "postgres://postgres:localdemo@db/postgres?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	driver, err = neo4j.NewDriverWithContext("bolt://graph:7687", neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	defer driver.Close(ctx)
	c, err := loadCatalog(ctx)
	if err != nil {
		t.Fatal(err)
	}
	key := "Blueprint/private-api/1.1.0"
	found := false
	for _, r := range list(c[key].Governance["reviews"]) {
		if obj(r)["reference"] == "EXAMPLE-234" {
			found = true
		}
	}
	if !found {
		t.Fatal("review missing after restart")
	}
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	session := driver.NewSession(ctx, neo4j.SessionConfig{})
	defer session.Close(ctx)
	sorted := func(edges []Edge) []string {
		var out []string
		for _, e := range edges {
			if len(e.Properties) == 0 {
				e.Properties = nil
			}
			out = append(out, string(raw(e)))
		}
		slices.Sort(out)
		return out
	}
	want := sorted(p.edges)
	verify := func() string {
		rows, err := session.Run(ctx, "MATCH (n:Explorer) RETURN n.id,properties(n)", nil)
		if err != nil {
			t.Fatal(err)
		}
		seen := map[string]bool{}
		for rows.Next(ctx) {
			v := rows.Record().Values
			id := str(v[0])
			if seen[id] || string(raw(p.nodes[id])) != string(raw(v[1])) {
				t.Fatalf("unexpected node %s %s vs %s", id, raw(v[1]), raw(p.nodes[id]))
			}
			seen[id] = true
		}
		if rows.Err() != nil || len(seen) != len(p.nodes) {
			t.Fatalf("nodes %d/%d %v", len(seen), len(p.nodes), rows.Err())
		}
		edges, err := graphEdges(ctx, c)
		if err != nil {
			t.Fatal(err)
		}
		got := sorted(edges)
		if len(got) != len(want) {
			t.Fatalf("edges %d/%d", len(got), len(want))
		}
		for i, s := range got {
			if s != want[i] {
				t.Fatalf("edge %s vs %s", s, want[i])
			}
		}
		return string(raw([]any{impact(c, edges, key), eligibility(c, edges, key), c.relationships(key, edges, "")}))
	}
	dirty = false
	before := verify()
	tx, err := session.BeginTransaction(ctx)
	if err != nil {
		t.Fatal(err)
	}
	result, err := tx.Run(ctx, "MATCH (n:Explorer) DETACH DELETE n", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = result.Consume(ctx); err != nil {
		t.Fatal(err)
	}
	if err = tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if verify() != before {
		t.Fatal("interrupted projection changed results")
	}
	if err = (&workspace{Catalog: c}).project(ctx); err != nil {
		t.Fatal(err)
	}
	if verify() != before {
		t.Fatal("projection rebuild changed results")
	}
	t.Logf("%d records, %d nodes and %d edges verified", len(c), len(p.nodes), len(want))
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
