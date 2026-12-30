package main

import (
	"context"
	_ "embed"
	"encoding/json"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed catalog_schema.sql
var catalogSchema string

//go:embed build_schema.sql
var buildSchema string

//go:embed atlas.json
var atlas []byte

//go:embed orders-data-modernization.yaml
var ordersAgreement string

//go:embed orders-database.yaml
var databaseAgreement string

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
	// Resolve the pinned source state before freezing the partial Orders agreement.
	if source := c[str(obj(contract.Specification["baseline"])["contract"])]; source != nil {
		if err := c.resolveComposition(source); err != nil {
			return nil, err
		}
	}
	if err := c.materializeContract(contract, nil, nil); err != nil {
		return nil, err
	}
	choice, err := parseDefinition(databaseAgreement)
	if err != nil {
		return nil, err
	}
	proposal := new(Entity)
	if err := decode(choice, proposal); err != nil {
		return nil, err
	}
	return []*Entity{contract, proposal}, nil
}

var db *pgxpool.Pool

type records map[string]json.RawMessage
type scope struct {
	Platform, Pin string
	Members       map[string]string
	Bindings      [][]string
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
		if err := e.readHistorical(); err != nil {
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
