package main

import (
	"context"
	_ "embed"
	"encoding/json"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed schema.sql
var schema string

//go:embed atlas.json
var atlas []byte

//go:embed orders-data-modernization.yaml
var ordersAgreement string

func agreementSeed() ([]*Entity, error) {
	record, err := parseDefinition(ordersAgreement)
	if err != nil {
		return nil, err
	}
	contract := new(Entity)
	if err := decode(record, contract); err != nil {
		return nil, err
	}
	var entities []*Entity
	if err := json.Unmarshal(atlas, &entities); err != nil {
		return nil, err
	}
	c := Catalog{}
	for _, e := range entities {
		c[e.Key()] = e
	}
	if err := c.materializeContract(contract, nil, nil); err != nil {
		return nil, err
	}
	return []*Entity{contract}, nil
}

var db *pgxpool.Pool

type records map[string]json.RawMessage
type scope struct {
	Platform, Pin string
	Members       map[string]string
	Bindings      [][]string
}

func initStore(ctx context.Context) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, schema); err != nil {
		return err
	}
	var populated bool
	if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM atlas_records)").Scan(&populated); err != nil {
		return err
	}
	if !populated {
		var entities []*Entity
		if err = json.Unmarshal(atlas, &entities); err != nil {
			return err
		}
		for _, e := range entities {
			seedGovernance(e)
			if _, err = tx.Exec(ctx, "INSERT INTO atlas_records (body) VALUES ($1)", raw(e)); err != nil {
				return err
			}
		}
	}
	// Install missing references atomically without overwriting edited drafts.
	additions, err := agreementSeed()
	if err != nil {
		return err
	}
	for _, e := range additions {
		if _, err = tx.Exec(ctx, "INSERT INTO atlas_records (body) VALUES ($1) ON CONFLICT DO NOTHING", raw(e)); err != nil {
			return err
		}
	}
	rows, err := tx.Query(ctx, "SELECT body FROM atlas_records")
	if err != nil {
		return err
	}
	c, err := readCatalog(rows)
	if err != nil {
		return err
	}
	if _, err = c.projection(); err != nil {
		return err
	}
	if err = seedProduction(ctx, tx, c); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

type part struct {
	Key, Name, Group, BP string
	Rev                  int
}
type app struct {
	Name, Owner, Cap, Snapshot string
	Parts                      []part
	Links                      [][]string
}
type workspace struct {
	stateKeys  map[string]string
	Catalog    Catalog
	Data       doc
	Apps       map[string]app
	Scopes     []scope
	Activities map[string]*activity
}

func loadCatalog(ctx context.Context) (Catalog, error) {
	rows, err := db.Query(ctx, "SELECT body FROM atlas_records ORDER BY kind,id,version")
	if err != nil {
		return nil, err
	}
	return readCatalog(rows)
}

func readCatalog(rows pgx.Rows) (Catalog, error) {
	defer rows.Close()
	c := Catalog{}
	for rows.Next() {
		e := new(Entity)
		if err := rows.Scan(e); err != nil {
			return nil, err
		}
		c[e.Key()] = e
	}
	return c, rows.Err()
}
func load(ctx context.Context) (*workspace, error) {
	c, err := loadCatalog(ctx)
	if err != nil {
		return nil, err
	}
	return c.workspace()
}
