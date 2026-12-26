package main

import (
	"context"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
	"log"
	"net/http"
	"regexp"
	"sync"
)

var lock sync.Mutex
var dirty = true
var groupPattern = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")

func atlasRoutes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", decisionAPI)
	mux.HandleFunc("GET /api/explorer", decisionAPI)
	mux.HandleFunc("GET /api/decisions", decisionAPI)
	mux.HandleFunc("/api/decisions/{action}", decisionAPI)
	mux.HandleFunc("GET /api/entities", decisionAPI)
	mux.HandleFunc("/api/entities/{entity...}", decisionAPI)
	return mux
}

func main() {
	ctx := context.Background()
	var err error
	db, err = pgxpool.New(ctx, "postgres://postgres:localdemo@db/postgres?sslmode=disable")
	if err != nil {
		log.Fatal(err)
	}
	driver, err = neo4j.NewDriverWithContext("bolt://graph:7687", neo4j.NoAuth())
	if err != nil {
		log.Fatal(err)
	}
	if _, err = db.Exec(ctx, schema); err != nil {
		log.Fatal(err)
	}
	log.Fatal(http.ListenAndServe(":8000", atlasRoutes()))
}
