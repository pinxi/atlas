package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

// Historical HTTP tests exercise the original fixture through an isolated
// test server. Neither its routes nor its tables exist in the runtime app.
const historicalSchema = `CREATE TABLE atlas_records (
 body jsonb NOT NULL CHECK (jsonb_typeof(body)='object'),
 kind text GENERATED ALWAYS AS (body->>'kind') STORED,
 id text GENERATED ALWAYS AS (body->>'id') STORED,
 version text GENERATED ALWAYS AS (body->>'version') STORED,
 PRIMARY KEY(kind,id,version)
);

CREATE UNIQUE INDEX atlas_current_revision
 ON atlas_records(kind,id) WHERE body#>>'{lifecycle,current}' = 'true';

-- Append one event per atomic promotion. Each contains the complete set of
-- responsibility → source pins for deterministic historical reads.
CREATE TABLE atlas_production (
 sequence bigint PRIMARY KEY,
 effective_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 contract text NOT NULL,
 state text NOT NULL,
 previous jsonb NOT NULL,
 selections jsonb NOT NULL CHECK (jsonb_typeof(selections)='object')
);`

func historicalFixture(t *testing.T) string {
	t.Helper()
	ctx := context.Background()
	oldDB, oldDriver, oldDirty := db, driver, dirty
	t.Cleanup(func() { db, driver, dirty = oldDB, oldDriver, oldDirty })
	var err error
	// A canceled HTTP request can cause pgx to replace its connection.
	// Keep the isolated fixture available across those reconnects.
	namespace := fmt.Sprintf("fixture_%d", time.Now().UnixNano())
	db, err = pgxpool.New(ctx, "postgres://postgres:localdemo@db/postgres?sslmode=disable&search_path="+namespace)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if _, err = db.Exec(ctx, "CREATE SCHEMA "+namespace); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec(ctx, "DROP SCHEMA "+namespace+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	driver, err = neo4j.NewDriverWithContext("bolt://graph:7687", neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { driver.Close(ctx) })
	dirty = true
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, historicalSchema); err != nil {
		t.Fatal(err)
	}
	c := sample(t)
	for _, record := range c {
		if _, err = tx.Exec(ctx, "INSERT INTO atlas_records(body) VALUES ($1)", raw(record)); err != nil {
			t.Fatal(err)
		}
	}
	if err = seedProduction(ctx, tx, c); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/entities", entityAPI)
	mux.HandleFunc("GET /api/entities/{kind}/{id}/{version}", entityAPI)
	mux.HandleFunc("/api/entities/{kind}/{id}/{version}/{action}", entityAPI)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return server.URL
}
