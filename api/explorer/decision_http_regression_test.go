package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

// Each pool sees a private journal across all its connections. Run these
// tests serially before API startup because they share disposable Memgraph.
func isolatedDecisionAPI(t testing.TB) *atlasAPI {
	t.Helper()
	if os.Getenv("ISOLATED_RECORD_TEST") != "1" || os.Getenv("EXPLORER_API") != "" {
		t.Skip("requires disposable storage before API startup")
	}
	ctx := context.Background()
	namespace := fmt.Sprintf("decision_test_%d", time.Now().UnixNano())
	pool, err := pgxpool.New(ctx, "postgres://postgres:localdemo@db/postgres?sslmode=disable&search_path="+namespace)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err := pool.Exec(ctx, "CREATE SCHEMA "+namespace); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := pool.Exec(ctx, "DROP SCHEMA "+namespace+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	graph, err := neo4j.NewDriverWithContext("bolt://graph:7687", neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { graph.Close(ctx) })
	if _, err := pool.Exec(ctx, catalogSchema); err != nil {
		t.Fatal(err)
	}
	return &atlasAPI{store: atlasStore{db: pool, graph: graph}}
}

func TestDecisionHTTPRegression(t *testing.T) {
	handler := isolatedDecisionAPI(t).routes()
	// Keep both instances alive. A broken journal on the second instance
	// must not change the first handler's storage or readiness.
	unavailable := isolatedDecisionAPI(t)
	if _, err := unavailable.store.db.Exec(t.Context(), "DROP TABLE atlas_decisions"); err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	unavailable.routes().ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/health", nil))
	if w.Code != http.StatusServiceUnavailable || strings.TrimSpace(w.Body.String()) != `{"error":"Decision history unavailable"}` {
		t.Fatalf("unavailable journal returned %d %s", w.Code, w.Body.String())
	}

	call := func(path string, body doc, status int) doc {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if body != nil {
			req = httptest.NewRequest(http.MethodPost, path, bytes.NewReader(raw(body)))
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		var out doc
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		if rec.Code != status || rec.Header().Get("Content-Type") != "application/json" || rec.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s: got %d %v, error %v", path, rec.Code, rec.Header(), out["error"])
		}
		return out
	}
	if health := call("/api/health", nil, 200); len(health) != 1 || health["ready"] != true {
		t.Fatalf("unexpected readiness response %v", health)
	}
	first := call("/api/explorer", nil, 200)
	seq := contractSequence(first["sequence"])
	if seq < 2 || len(list(first["history"])) != seq || len(list(first["examples"])) == 0 || len(list(first["schema"])) != len(decisionRules) {
		t.Fatal("Explorer lost seed history, examples or relationship rules")
	}
	const evidencePath = "/api/decisions/evidence?subject=Application%2Forders%23ledger"
	call("/api/decisions/evidence", nil, 400)
	call(evidencePath, doc{}, 405)
	call(evidencePath+"&sequence=1", nil, 409)
	evidence := call(fmt.Sprintf("%s&sequence=%d", evidencePath, seq), nil, 200)
	if evidence["sequence"] != first["sequence"] || !strings.Contains(string(raw(evidence["current"])), "Product/amazon-aurora") {
		t.Fatal("Expected read-only Orders Ledger evidence at the Explorer sequence")
	}
	const orders = "Application/orders"
	filtered := call("/api/decisions/catalog?kind=Application&q=Application%2Forders", nil, 200)
	records := list(filtered["records"])
	if filtered["sequence"] != first["sequence"] || len(records) != 1 || obj(records[0])["key"] != orders {
		t.Fatal("expected the Orders application at the Explorer sequence")
	}
	var incident []any
	for _, value := range list(first["edges"]) {
		if edge := obj(value); edge["from"] == orders || edge["to"] == orders {
			incident = append(incident, value)
		}
	}
	if len(incident) == 0 || !reflect.DeepEqual(incident, filtered["edges"]) {
		t.Fatal("filtered catalog must retain exactly the incident edges in Explorer order")
	}
	request := doc{"sequence": seq, "baseline": seq, "contract": decisionExample("orders-reporting-isolation")}
	preview := call("/api/decisions/preview", request, 200)
	if preview["sequence"] != first["sequence"] || preview["baseline"] != first["sequence"] ||
		!reflect.DeepEqual(preview["current"], first["current"]) || reflect.DeepEqual(preview["target"], first["current"]) ||
		len(list(preview["changes"])) == 0 || !reflect.DeepEqual(preview["issues"], []any{}) {
		t.Fatal("preview must compare the proposed change against the current selection")
	}
	request["sequence"] = seq - 1
	if conflict := call("/api/decisions/preview", request, 409); conflict["error"] != stale.Error() {
		t.Fatal("expected stale sequence conflict")
	}
	after := call("/api/explorer", nil, 200)
	for _, field := range []string{"sequence", "current", "history", "edges"} {
		if !reflect.DeepEqual(first[field], after[field]) {
			t.Fatalf("preview or filtering changed Explorer %s", field)
		}
	}
}
