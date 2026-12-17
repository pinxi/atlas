package main

import (
	"encoding/json"
	"github.com/jackc/pgx/v5/pgxpool"
	"testing"
)

func TestPostgresAtomicHistory(t *testing.T) {
	pool, err := pgxpool.New(ctx, "postgres://postgres:localdemo@db/postgres?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	// All schema and fixture work is private to this transaction.
	if _, err = tx.Exec(ctx, "CREATE SCHEMA isolated_test; SET LOCAL search_path=isolated_test;"+migration); err != nil {
		t.Fatal(err)
	}
	var docs []Doc
	if err = json.Unmarshal(seed, &docs); err != nil {
		t.Fatal(err)
	}
	if _, err = insert(tx, Catalog{}, docs, false); err != nil {
		t.Fatal(err)
	}
	c, err := load(tx)
	if err != nil {
		t.Fatal(err)
	}
	before, err := export(c, "orders@hybrid")
	if err != nil {
		t.Fatal(err)
	}
	first, _ := json.Marshal(before)
	sub, err := tx.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	// Simulate a lost client immediately before commit.
	next := Doc{"type": "Core", "logical": "sandbox", "id": "sandbox@1", "version": "1", "label": "test"}
	if _, err = insert(sub, c, []Doc{next}, false); err != nil {
		t.Fatal(err)
	}
	if err = sub.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	c, err = load(tx)
	if err != nil {
		t.Fatal(err)
	}
	var seq int64
	if err = tx.QueryRow(ctx, head).Scan(&seq); err != nil || seq != 1 || c["sandbox@1"] != nil {
		t.Fatal(seq, err)
	}
	after, err := export(c, "orders@hybrid")
	if err != nil {
		t.Fatal(err)
	}
	second, _ := json.Marshal(after)
	if string(first) != string(second) {
		t.Fatal("export changed")
	}
	// Add the architecture fixtures to an existing catalog twice.
	for range 2 {
		if err = addFixtures(tx, c); err != nil {
			t.Fatal(err)
		}
	}
	if err = tx.QueryRow(ctx, "SELECT count(*) FROM outbox").Scan(&seq); err != nil || seq != 2 {
		t.Fatal(seq, err)
	}
	if err = tx.QueryRow(ctx, "SELECT count(DISTINCT kind) FROM relationships").Scan(&seq); err != nil || seq != 15 {
		t.Fatal(seq, err)
	}
	d := c["orders@hybrid"]
	branch := Doc{"type": "Snapshot", "logical": "orders", "id": "orders@next", "version": "next", "label": "Next", "subsystems": d["subsystems"], "bindings": d["bindings"]}
	if _, err = insert(tx, c, []Doc{branch}, false); err != nil {
		t.Fatal(err)
	}
	if err = tx.QueryRow(ctx, `SELECT count(*) FROM relationships WHERE kind='INCLUDES' AND target='orders@next' AND source='platform-snapshot/orders@next'`).Scan(&seq); err != nil || seq != 1 {
		t.Fatal(seq, err)
	}
	after, err = export(c, "orders@hybrid")
	if err != nil {
		t.Fatal(err)
	}
	second, _ = json.Marshal(after)
	if string(first) != string(second) {
		t.Fatal("upgrade modified the existing design")
	}
}
