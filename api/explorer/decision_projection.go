package main

import (
	"context"
	"crypto/sha256"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

// Project Current. Historical scopes are reconstructed from their frozen journal entry.
func (s *atlasStore) projectDecision(ctx context.Context, rev decisionRevision) (err error) {
	// Leave the caller time to answer when the graph does not respond.
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	parent := ctx
	ctx, finish := startPhase(parent, "decision.projection.check")
	// Finish whichever phase is active on each early return.
	defer func() { finish(err) }()
	session := s.graph.NewSession(ctx, neo4j.SessionConfig{})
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

	finish(nil)
	ctx, finish = startPhase(parent, "decision.projection.rebuild")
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
