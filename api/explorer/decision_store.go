package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"log"
	"maps"
	"slices"
	"time"

	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

// The primary key arbitrates simultaneous writes against the same base.
// The head check also rejects skipped revisions.
func appendDecision(ctx context.Context, expected int, next decisionRevision) error {
	next.Sequence = expected + 1
	tag, err := db.Exec(ctx, `INSERT INTO atlas_decisions(body)
        SELECT $1 WHERE (SELECT COALESCE(MAX(sequence), 0) FROM atlas_decisions) = $2
        ON CONFLICT (sequence) DO NOTHING`, raw(next), expected)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return stale
	}
	// Do not report a committed write as failed when only the rebuildable
	// projection is unavailable. The next read repairs any missing projection.
	if err := projectDecision(ctx, next); err != nil {
		log.Printf("Decision %d saved; retrying graph on next read: %v", next.Sequence, err)
	}
	return nil
}

func decisionHistory(ctx context.Context) ([]decisionRevision, error) {
	for {
		rows, err := db.Query(ctx, `SELECT body FROM atlas_decisions ORDER BY sequence`)
		if err != nil {
			return nil, err
		}
		var history []decisionRevision
		for rows.Next() {
			var rev decisionRevision
			if err := rows.Scan(&rev); err != nil {
				rows.Close()
				return nil, err
			}
			history = append(history, rev)
		}
		if rows.Err() != nil {
			return nil, rows.Err()
		}
		if len(history) != 0 {
			// Every answer comes from the journal. An unavailable graph only
			// delays its own rebuild until a later read.
			if err := projectDecision(ctx, history[len(history)-1]); err != nil {
				log.Printf("Graph projection unavailable; retrying on next read: %v", err)
			}
			return history, nil
		}
		// Install the synthetic journal atomically on an empty store. Never
		// append seed releases to an existing production selection.
		var entities []*Entity
		if err := json.Unmarshal(atlas, &entities); err != nil {
			return nil, err
		}
		catalog := Catalog{}
		for _, e := range entities {
			catalog[e.Key()] = e
		}
		initial, err := initialDecisions(catalog)
		if err != nil {
			return nil, err
		}
		_, err = db.Exec(ctx, `INSERT INTO atlas_decisions(body)
			SELECT value FROM jsonb_array_elements($1::jsonb)
			WHERE NOT EXISTS (SELECT FROM atlas_decisions)
			ON CONFLICT (sequence) DO NOTHING`, raw(initial))
		if err != nil {
			return nil, err
		}
		// Re-read the winning seed using the same JSON normalization as later reads.
	}
}

// Project Current. Historical scopes are reconstructed from their frozen journal entry.
func projectDecision(ctx context.Context, rev decisionRevision) error {
	// Leave the caller time to answer when the graph does not respond.
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	session := driver.NewSession(ctx, neo4j.SessionConfig{})
	defer session.Close(ctx)
	tx, err := session.BeginTransaction(ctx)
	if err != nil {
		return err
	}
	defer tx.Close(ctx)
	// A new prototype dataset may have the same sequence and number of
	// relationships with entirely different pins, properties or origins.
	const projectionVersion = 4
	edges := decisionEdges(rev.Current)
	fingerprint := fmt.Sprintf("%x", sha256.Sum256(raw(doc{
		"records": slices.Sorted(maps.Keys(rev.Current.Records)), "edges": edges,
	})))
	head, err := tx.Run(ctx, `MATCH (n:AtlasDecision) OPTIONAL MATCH (n)-[r]->(:AtlasDecision)
        RETURN max(n.sequence), count(r), min(coalesce(n.projection,0)), min(n.fingerprint)`, nil)
	if err != nil {
		return err
	}
	row, err := head.Single(ctx)
	if err != nil {
		return err
	}
	if seq, ok := row.Values[0].(int64); ok && (seq > int64(rev.Sequence) ||
		seq == int64(rev.Sequence) && row.Values[1] == int64(len(edges)) && row.Values[2] == int64(projectionVersion) && row.Values[3] == fingerprint) {
		return nil
	}

	run := func(q string, args doc) error {
		result, e := tx.Run(ctx, q, args)
		if e != nil {
			return e
		}
		_, e = result.Consume(ctx)
		return e
	}
	ids := map[string]bool{}
	for id := range rev.Current.Records {
		ids[id] = true
	}
	groups := map[string][]doc{}
	for _, edge := range edges {
		rel, src, dst := str(edge["type"]), str(edge["from"]), str(edge["to"])
		// Only relationship names declared in the validated schema may enter
		// the Cypher query. All identifiers and properties stay parameterized.
		if !decisionRuleAllows(rev.Current.nodeKind(src), rel, rev.Current.nodeKind(dst), str(obj(edge["properties"])["field"])) {
			return fmt.Errorf("unsupported decision relationship %s %s %s", src, rel, dst)
		}
		ids[src], ids[dst] = true, true
		props := doc{"details": string(raw(edge))}
		for k, v := range obj(edge["properties"]) {
			if k == "details" {
				continue
			}
			switch v.(type) {
			case string, bool, float64:
				props[k] = v
			}
		}
		groups[rel] = append(groups[rel], doc{"src": src, "dst": dst, "props": props})
	}
	if err = run("MATCH (n:AtlasDecision) DETACH DELETE n", nil); err != nil {
		return err
	}
	if err = run("UNWIND $ids AS id CREATE (:AtlasDecision {id:id,sequence:$seq,projection:$projection,fingerprint:$fingerprint})", doc{"ids": slices.Sorted(maps.Keys(ids)), "seq": rev.Sequence, "projection": projectionVersion, "fingerprint": fingerprint}); err != nil {
		return err
	}
	for _, rel := range slices.Sorted(maps.Keys(groups)) {
		q := `UNWIND $rows AS x MATCH (a:AtlasDecision {id:x.src}), (b:AtlasDecision {id:x.dst})
              CREATE (a)-[r:` + rel + `]->(b) SET r += x.props`
		if err = run(q, doc{"rows": groups[rel]}); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
