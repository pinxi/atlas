package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"slices"
	"strings"
	"time"
)

//go:embed demo.json
var seed []byte

//go:embed 001.sql
var migration string

//go:embed banking.json
var banking []byte

//go:embed bankplatform.json
var bankPlatform []byte

//go:embed versions.json
var versions []byte

//go:embed platforms.json
var platforms []byte

var db *pgxpool.Pool
var ctx = context.Background()
var conflict = errors.New("catalog changed; reload before saving this draft")

const head = "SELECT coalesce(max(seq),0) FROM outbox"

type Change struct {
	Seq     int64
	Records []Doc
}

func initDB() error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, migration); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(2026)"); err != nil {
		return err
	}
	var version int
	if err = tx.QueryRow(ctx, "SELECT model_version FROM projection").Scan(&version); err != nil {
		return err
	}
	c, err := load(tx)
	if err != nil {
		return err
	}
	previous := len(c)
	if err = addFixtures(tx, c); err != nil {
		return err
	}
	if version < 1 {
		if _, err = tx.Exec(ctx, "UPDATE relationships SET kind='REQUIRES',usage=true WHERE source LIKE 'scale/%'"); err != nil {
			return err
		}
		if len(c) == previous {
			if err = writeModel(tx, c); err != nil {
				return err
			}
		}
		if _, err = tx.Exec(ctx, "UPDATE projection SET checkpoint=-1, model_version=1"); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func addFixtures(tx pgx.Tx, c Catalog) error {
	var pending []Doc
	for _, fixture := range [][]byte{seed, versions, platforms, banking, bankPlatform} {
		var docs []Doc
		if err := json.Unmarshal(fixture, &docs); err != nil {
			return err
		}
		for _, d := range docs {
			if c[str(d["id"])] == nil {
				pending = append(pending, d)
			}
		}
	}
	if len(pending) == 0 {
		return nil
	}
	_, err := insert(tx, c, pending, false)
	return err
}

func load(tx pgx.Tx) (Catalog, error) {
	rows, err := tx.Query(ctx, "SELECT body FROM revisions WHERE NOT scale AND NOT modeled ORDER BY id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	c := Catalog{}
	for rows.Next() {
		var d Doc
		if err = rows.Scan(&d); err != nil {
			return nil, err
		}
		c[str(d["id"])] = d
	}
	return c, rows.Err()
}

func insert(tx pgx.Tx, c Catalog, docs []Doc, scale bool) (string, error) {
	if len(docs) == 0 {
		return "", errors.New("records required")
	}
	var ids []string
	var nodes, rels [][]any
	lastID := str(docs[len(docs)-1]["id"])

	for _, d := range docs {
		if d["type"] == "Platform" {
			for k := range object(d["nodes"]) {
				docs = append(docs, resource(d, k))
			}
		}
	}
	for _, d := range docs {
		id := str(d["id"])

		if c[id] != nil {
			return "", fmt.Errorf("duplicate revision %s", id)
		}
		if !scale && strings.HasPrefix(id, "scale/") {
			return "", errors.New("scale namespace reserved")
		}
		c[id] = d
		ids = append(ids, id)
		nodes = append(nodes, []any{id, d, scale})
	}
	for _, id := range ids {
		if !scale {
			if err := validate(c, id); err != nil {
				return "", err
			}
		}
		if scale {
			for _, e := range edges(c, id) {
				rels = append(rels, []any{e.ID, e.Source, e.Target, "REQUIRES", e.Label, true})
			}
		}
	}
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"revisions"}, []string{"id", "body", "scale"}, pgx.CopyFromRows(nodes)); err != nil {
		return "", err
	}
	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"relationships"}, []string{"id", "source", "target", "kind", "label", "usage"}, pgx.CopyFromRows(rels)); err != nil {
		return "", err
	}
	for _, d := range docs {
		if d["type"] == "Snapshot" && str(d["role"]) != "" {
			if _, err := tx.Exec(ctx, "INSERT INTO roles VALUES($1,$2,$3) ON CONFLICT(contract,role) DO UPDATE SET revision=excluded.revision", d["logical"], d["role"], d["id"]); err != nil {
				return "", err
			}
		}
	}
	if !scale {
		return lastID, writeModel(tx, c)
	}
	_, err := tx.Exec(ctx, "INSERT INTO outbox(ids) VALUES($1)", ids)
	return lastID, err
}

func scaleSeed(tx pgx.Tx, c Catalog) (Doc, error) {
	start := time.Now()
	var count int
	if err := tx.QueryRow(ctx, "SELECT count(*) FROM revisions WHERE scale").Scan(&count); err != nil {
		return nil, err
	}
	if count != 0 {
		return Doc{"existing": count}, nil
	}
	var docs []Doc
	for i := 0; i < 30000; i++ {
		unit := []string{"Retail", "Treasury", "Claims", "Distribution", "Digital", "Markets"}[i%6]
		name := fmt.Sprintf("%s %s %04d", unit, []string{"Statements", "Inventory", "Pricing", "Reporting", "Fulfillment"}[i/6%5], i/30)
		logical := fmt.Sprintf("scale/%05d", i)
		instances := Doc{}
		for k := 0; k < 3; k++ {
			key := []string{"api", "jobs", "web"}[k]
			v := []string{"private-api", "private-worker", "public-web"}[k]
			if k == 2 && i%2 == 0 {
				continue
			}
			instances[key] = Doc{"variant": "cloud/compute/variant/" + v + "@1.0.0", "inputs": Doc{}}
		}
		docs = append(docs, Doc{"logical": logical, "id": logical + "@1", "version": "1", "type": "Subsystem", "label": name, "unit": unit, "owner": fmt.Sprintf("%s team %d", unit, i%97), "instances": instances})
	}
	_, err := insert(tx, c, docs, true)
	return Doc{"seedSeconds": time.Since(start).Seconds()}, err
}

func export(c Catalog, id string) (Doc, error) {
	ex, err := expand(c, id)
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	records := []Doc{}
	links := []Edge{}
	var walk func(string)
	walk = func(key string) {
		if seen[key] {
			return
		}
		seen[key] = true
		records = append(records, c[key])
		for _, e := range edges(c, key) {
			if e.Type == "derivedFrom" || e.Type == "groupsApplication" {
				continue
			}
			links = append(links, e)
			walk(e.Target)
		}
	}
	walk(id)
	return Doc{"schemaVersion": 1, "root": id, "effective": ex, "records": records, "edges": links, "diagnostics": []string{}}, nil
}

func readCatalog(tx pgx.Tx, c Catalog, seq int64, q string) (Doc, error) {
	roles := map[string]map[string]string{}
	rows, err := tx.Query(ctx, "SELECT * FROM roles")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var contract, role, id string
		if err = rows.Scan(&contract, &role, &id); err != nil {
			return nil, err
		}
		if roles[contract] == nil {
			roles[contract] = map[string]string{}
		}
		roles[contract][role] = id
	}
	ids := []string{}
	for id, d := range c {
		b, _ := json.Marshal(d)
		if strings.Contains(strings.ToLower(string(b)), strings.ToLower(q)) {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	docs := []Doc{}
	for _, id := range ids {
		docs = append(docs, c[id])
	}
	return Doc{"seq": seq, "roles": roles, "records": docs}, rows.Err()
}

// Recompute the small, synthetic catalog atomically with the immutable inputs.
// Scale fixtures have their own incremental projection and never enter this set.
func writeModel(tx pgx.Tx, c Catalog) error {
	m, err := buildModel(c)
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM relationships WHERE source NOT LIKE 'scale/%';
 DELETE FROM revisions WHERE modeled;
 DELETE FROM architecture_contexts`); err != nil {
		return err
	}
	var ids []string
	var nodes, links, views [][]any
	for id, n := range m.nodes {
		ids = append(ids, id)
		if c[id] == nil {
			nodes = append(nodes, []any{id, n, true})
		}
	}
	for _, e := range m.links {
		links = append(links, []any{e.ID, e.Source, e.Target, e.Type, e.Label, m.usage[e.ID], m.props[e.ID]})
	}
	for _, s := range m.contexts {
		views = append(views, []any{s.ID, s})
	}
	if _, err = tx.CopyFrom(ctx, pgx.Identifier{"revisions"}, []string{"id", "body", "modeled"}, pgx.CopyFromRows(nodes)); err != nil {
		return err
	}
	if _, err = tx.CopyFrom(ctx, pgx.Identifier{"relationships"}, []string{"id", "source", "target", "kind", "label", "usage", "properties"}, pgx.CopyFromRows(links)); err != nil {
		return err
	}
	if _, err = tx.CopyFrom(ctx, pgx.Identifier{"architecture_contexts"}, []string{"id", "body"}, pgx.CopyFromRows(views)); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, "INSERT INTO outbox(ids) VALUES($1)", ids)
	return err
}

// Read the same transactionally materialized node and edge set as Explorer.
// Scope IDs are exact snapshot IDs. No mutable role resolution on reads.
func readScope(tx pgx.Tx, id string) (*model, error) {
	var s scope
	if err := tx.QueryRow(ctx, "SELECT body FROM architecture_contexts WHERE id=$1", id).Scan(&s); err != nil {
		return nil, fmt.Errorf("unknown snapshot %q: %w", id, err)
	}
	m := &model{contexts: []scope{s}, nodes: Catalog{}, links: map[string]Edge{}, plans: Catalog{}}
	nodes, err := tx.Query(ctx, "SELECT body FROM revisions WHERE id=ANY($1)", s.Nodes)
	if err != nil {
		return nil, err
	}
	defer nodes.Close()
	for nodes.Next() {
		var d Doc
		if err := nodes.Scan(&d); err != nil {
			return nil, err
		}
		d["layer"] = layer(str(d["type"]))
		m.nodes[str(d["id"])] = d
		if d["type"] == "Contract" {
			for _, pin := range object(d["states"]) {
				m.plans[str(pin)] = d
			}
		}
	}
	if err := nodes.Err(); err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, "SELECT id,source,target,kind,label FROM relationships WHERE id=ANY($1)", s.Edges)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var e Edge
		if err := rows.Scan(&e.ID, &e.Source, &e.Target, &e.Type, &e.Label); err != nil {
			return nil, err
		}
		m.links[e.ID] = e
	}
	return m, rows.Err()
}
