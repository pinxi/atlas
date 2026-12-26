package main

import (
	"context"
	"fmt"
	"github.com/jackc/pgx/v5"
	"time"
)

func (c Catalog) validateSelections() error {
	seen := map[string]bool{}
	for _, e := range c {
		if current, exists := e.Lifecycle["current"]; exists {
			value, ok := current.(bool)
			if !ok {
				return fmt.Errorf("invalid current flag for %s", e.Key())
			}
			if !value {
				continue
			}
			id := e.Kind + "/" + e.ID
			if seen[id] || e.Lifecycle["status"] != "Published" {
				return fmt.Errorf("current selection must be one published revision of %s", id)
			}
			seen[id] = true
		}
	}
	return nil
}

// Compare both the caller's previous selection and the target audit sequence.
// Clear the previous row first, within the same transaction as the new pin.
func selectCurrent(ctx context.Context, c Catalog, e *Entity, previous string) error {
	if e.Lifecycle["status"] != "Published" {
		return fmt.Errorf("only published revisions can be current")
	}
	var old *Entity
	for _, r := range c {
		if r.Kind == e.Kind && r.ID == e.ID && r.Lifecycle["current"] == true {
			old = r
		}
	}
	if old == e || (old == nil && previous != "") || (old != nil && old.Version != previous) {
		return stale
	}
	stamp := time.Now().UTC().Format(time.RFC3339Nano)
	change := doc{"from": previous, "to": e.Version, "recordedAt": stamp}
	tx, err := db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	for _, row := range []*Entity{old, e} {
		if row == nil {
			continue
		}
		row.Lifecycle["current"] = row == e
		seq := number(row.Audit["sequence"])
		row.Audit["sequence"] = seq + 1
		row.Audit["updatedAt"] = stamp
		row.Audit["selections"] = append(list(row.Audit["selections"]), change)
		tag, err := tx.Exec(ctx, "UPDATE atlas_records SET body=$1 WHERE kind=$2 AND id=$3 AND version=$4 AND (body#>>'{audit,sequence}')::bigint=$5", storedBody(row), row.Kind, row.ID, row.Version, int64(seq))
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return stale
		}
	}
	if _, err = c.projection(); err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	dirty = true
	return nil
}
