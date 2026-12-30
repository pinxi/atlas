package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"regexp"
	"sync"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
	"go.opentelemetry.io/otel"
)

var lock sync.Mutex
var dirty = true
var groupPattern = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")

type atlasAPI struct {
	store atlasStore
	// The development graph, or nil. Only the work summary reads it.
	development neo4j.DriverWithContext
}

func (api *atlasAPI) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", api.decisionAPI)
	mux.HandleFunc("GET /api/explorer", api.decisionAPI)
	mux.HandleFunc("GET /api/decisions", api.decisionAPI)
	mux.HandleFunc("/api/decisions/{action}", api.decisionAPI)
	mux.HandleFunc("GET /api/entities", api.decisionAPI)
	mux.HandleFunc("/api/entities/{entity...}", api.decisionAPI)
	mux.HandleFunc("GET /api/work", api.workAPI)
	mux.HandleFunc("POST /api/work", api.workAPI)
	mux.HandleFunc("GET /api/work/summary", api.summaryAPI)
	mux.HandleFunc("GET /api/runs", api.runsAPI)
	mux.HandleFunc("POST /api/runs", api.runsAPI)
	return mux
}

// envDefault returns the named environment variable, or fall back when unset
// or empty, so tests and disposable stacks can point each pool at its own
// target without changing the code.
func envDefault(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

func main() {
	ctx := context.Background()
	catalogDB, err := pgxpool.New(ctx, envDefault("ATLAS_DB_DSN", "postgres://postgres:localdemo@db/postgres?sslmode=disable"))
	if err != nil {
		log.Fatal("Atlas DB (catalog store) connection failed: ", err)
	}
	buildDB, err := pgxpool.New(ctx, envDefault("ATLAS_BUILD_DB_DSN", "postgres://postgres:localdemo@build_db/postgres?sslmode=disable"))
	if err != nil {
		log.Fatal("Atlas Build DB (work and run store) connection failed: ", err)
	}
	driver, err := neo4j.NewDriverWithContext("bolt://graph:7687", neo4j.NoAuth())
	if err != nil {
		log.Fatal(err)
	}
	// Each store's schema is applied only to its own pool. Neither ever
	// falls back to the other's tables if its own setup or connection fails.
	if _, err = catalogDB.Exec(ctx, catalogSchema); err != nil {
		log.Fatal("Atlas DB (catalog store) schema setup failed: ", err)
	}
	if _, err = buildDB.Exec(ctx, buildSchema); err != nil {
		log.Fatal("Atlas Build DB (work and run store) schema setup failed: ", err)
	}
	otel.SetErrorHandler(otel.ErrorHandlerFunc(func(error) { log.Print("OpenTelemetry export or processing failed") }))
	signals, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
	defer stop()
	telemetry, err := newTelemetry(ctx)
	if err != nil {
		log.Print("OpenTelemetry initialization failed, continuing without export")
	}
	api := &atlasAPI{store: atlasStore{db: catalogDB, build: buildDB, graph: driver}}
	if url := os.Getenv("ATLAS_DEV_GRAPH"); url != "" {
		// Connects on first use, so Atlas starts and serves without it.
		if api.development, err = neo4j.NewDriverWithContext(url, neo4j.NoAuth()); err != nil {
			log.Print("ATLAS_DEV_GRAPH is not a valid address, continuing without session usage")
		}
	}
	stopProfiler := startProfiler()
	defer stopProfiler()
	server := &http.Server{Addr: ":8000", Handler: telemetry.wrap(api.routes())}
	done := make(chan error, 1)
	go func() { done <- server.ListenAndServe() }()
	select {
	case err = <-done:
	case <-signals.Done():
		drain, cancel := context.WithTimeout(ctx, 5*time.Second)
		err = server.Shutdown(drain)
		cancel()
	}
	if telemetry != nil {
		flush, cancel := context.WithTimeout(ctx, 4*time.Second)
		if telemetry.shutdown(flush) != nil {
			log.Print("OpenTelemetry shutdown incomplete")
		}
		cancel()
	}
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
