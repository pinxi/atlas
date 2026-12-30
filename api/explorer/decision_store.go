package main

import (
	"context"
	"encoding/json"
	"sync"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

// db is the Atlas DB pool, scoped to the catalog journal (atlas_decisions)
// only. build is the Atlas Build DB pool, scoped to work, work activity,
// runs and run activity. Neither pool's tables are ever queried through the
// other's pool; there is no fallback from one store to the other.
type atlasStore struct {
	db           *pgxpool.Pool
	build        *pgxpool.Pool
	graph        neo4j.DriverWithContext
	decisionLock sync.Mutex
}

// Serialize each journal operation with its projection so an older snapshot
// cannot rebuild the graph after a later commit. Tasks use independent tables.
func (s *atlasStore) lockDecisions(ctx context.Context) {
	_, finish := startPhase(ctx, "decision.lock.wait")
	s.decisionLock.Lock()
	finish(nil)
}

type journalView int

const (
	fullJournal journalView = iota
	explorerSummary
)

// Rows decode into request-owned maps. Callers can compare and encode this
// snapshot after unlocking, even while another request commits a new head.
func (s *atlasStore) decisionHistory(ctx context.Context, view journalView) ([]decisionRevision, error) {
	s.lockDecisions(ctx)
	defer s.decisionLock.Unlock()
	history, err := s.loadDecisionJournal(ctx, view)
	if err != nil {
		return nil, err
	}
	if err := s.projectDecision(ctx, history[len(history)-1]); err != nil {
		telemetryLogger(ctx).WarnContext(ctx, "Graph projection unavailable, serving journal and retrying on next read")
	}
	return history, nil
}

func (s *atlasStore) appendDecision(ctx context.Context, expected int, next decisionRevision) error {
	// Another request may have committed during preparation. insertDecision
	// checks the original sequence atomically before we touch the graph.
	s.lockDecisions(ctx)
	defer s.decisionLock.Unlock()
	next.Sequence = expected + 1
	if err := s.insertDecision(ctx, expected, next); err != nil {
		return err
	}
	if err := s.projectDecision(ctx, next); err != nil {
		telemetryLogger(ctx).WarnContext(ctx, "Graph projection unavailable after journal commit, retrying on next read", "committed", true)
	}
	return nil
}

// The primary key arbitrates simultaneous writes against the same base.
// The head check also rejects skipped revisions.
func (s *atlasStore) insertDecision(ctx context.Context, expected int, next decisionRevision) error {
	writeCtx, finish := startPhase(ctx, "decision.journal.append")
	tag, err := s.db.Exec(writeCtx, `INSERT INTO atlas_decisions(body)
        SELECT $1 WHERE (SELECT COALESCE(MAX(sequence), 0) FROM atlas_decisions) = $2
        ON CONFLICT (sequence) DO NOTHING`, raw(next), expected)
	if err == nil && tag.RowsAffected() != 1 {
		err = stale
	}
	finish(err)
	return err
}

func (s *atlasStore) readDecisionJournal(ctx context.Context, view journalView) (history []decisionRevision, err error) {
	ctx, finish := startPhase(ctx, "decision.journal.read")
	defer func() { finish(err) }()
	query := `SELECT body FROM atlas_decisions ORDER BY sequence`
	if view == explorerSummary {
		// One statement gives the head and summaries the same PostgreSQL snapshot.
		// Only the head needs an architecture for catalog assembly and projection.
		query = `SELECT CASE WHEN sequence = (SELECT max(sequence) FROM atlas_decisions)
    THEN body
    ELSE jsonb_build_object(
      'sequence', sequence,
      'contract', body->'contract',
      'examples', CASE WHEN sequence = 1 THEN body->'examples' END)
    END FROM atlas_decisions ORDER BY sequence`
	}
	rows, err := s.db.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var rev decisionRevision
		if err := rows.Scan(&rev); err != nil {
			return nil, err
		}
		history = append(history, rev)
	}
	return history, rows.Err()
}

func (s *atlasStore) loadDecisionJournal(ctx context.Context, view journalView) ([]decisionRevision, error) {
	for {
		history, err := s.readDecisionJournal(ctx, view)
		if err != nil {
			return nil, err
		}
		if len(history) != 0 {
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
		_, err = s.db.Exec(ctx, `INSERT INTO atlas_decisions(body)
			SELECT value FROM jsonb_array_elements($1::jsonb)
			WHERE NOT EXISTS (SELECT FROM atlas_decisions)
			ON CONFLICT (sequence) DO NOTHING`, raw(initial))
		if err != nil {
			return nil, err
		}
		// Re-read the winning seed using the same JSON normalization as later reads.
	}
}
