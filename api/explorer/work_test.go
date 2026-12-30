package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestWorkValidation(t *testing.T) {
	items := map[string]workItem{
		"T-1": {ID: "T-1", Version: 2, Title: "Identify routes", Team: "Architecture", Status: "Ready", Priority: "Normal",
			Refs: []string{}, DependsOn: []string{}, Links: []workLink{}},
		"T-2": {ID: "T-2", Version: 1, DependsOn: []string{"T-1"}},
	}
	for _, example := range []struct {
		kind string
		item doc
	}{
		{"task", doc{"title": "  "}},
		{"task", doc{"title": "A", "unknown": true}},
		{"task", doc{"title": "A", "refs": nil}},
		{"task", doc{"title": "A", "status": "Blocked"}},
		{"task", doc{"title": "A", "status": "Done", "criteria": "Find routes"}},
		{"task", doc{"title": "A", "status": "Done", "criteria": "X", "evidence": "Y", "dependsOn": []string{"T-1"}}},
		{"task", doc{"title": "A", "dependsOn": []string{"T-1", "T-1"}}},
		{"task", doc{"title": "A", "links": []workLink{{"T-1", 1}}}},
		{"task", doc{"id": "T-1", "dependsOn": []string{"T-2"}}},
		{"objective", doc{"title": "A", "links": []workLink{{"T-1", 3}}}},
		{"objective", doc{"title": "A", "links": []workLink{{"T-9", 1}}}},
		{"objective", doc{"title": "A", "links": []workLink{{"T-1", 1}, {"T-1", 2}}}},
	} {
		req := workRequest{workEvent: workEvent{Kind: example.kind}, Expected: new(int)}
		if err := json.Unmarshal(raw(example.item), &req.Item); err != nil {
			t.Fatal(err)
		}
		*req.Expected = items[str(example.item["id"])].Version
		if _, err := req.prepare(items); err == nil {
			t.Errorf("accepted invalid %s %v", example.kind, example.item)
		}
	}
}

// Use a private schema, even in the disposable stack, on the Atlas Build DB
// service that work.go and runs.go actually use. Multiple connections let
// concurrent HTTP edits race without touching the running API's work.
func isolatedWork(t *testing.T, ddl string) (*pgxpool.Pool, http.Handler) {
	t.Helper()
	if os.Getenv("ISOLATED_RECORD_TEST") != "1" {
		t.Skip("requires isolated PostgreSQL")
	}
	ctx := context.Background()
	namespace := fmt.Sprintf("work_test_%d", time.Now().UnixNano())
	db, err := pgxpool.New(ctx, "postgres://postgres:localdemo@build-db/postgres?sslmode=disable&search_path="+namespace)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if _, err := db.Exec(ctx, "CREATE SCHEMA "+namespace); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Exec(ctx, "DROP SCHEMA "+namespace+" CASCADE") })
	if _, err := db.Exec(ctx, ddl); err != nil {
		t.Fatal(err)
	}
	api := &atlasAPI{store: atlasStore{build: db}}
	return db, api.routes()
}

func TestWorkStorage(t *testing.T) {
	db, handler := isolatedWork(t, buildSchema)
	ctx := context.Background()
	call := func(path string, body doc) *httptest.ResponseRecorder {
		method := "GET"
		if body != nil {
			method = "POST"
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(method, "/api/work"+path, bytes.NewReader(raw(body))))
		return rec
	}
	read := func(rec *httptest.ResponseRecorder, status int) workBoard {
		t.Helper()
		if rec.Code != status {
			t.Fatalf("expected %d received %d: %s", status, rec.Code, rec.Body)
		}
		var result workBoard
		if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	change := func(request, kind string, expected int, item doc) doc {
		return doc{"requestId": request, "kind": kind, "actor": "test", "expected": expected, "item": item}
	}
	empty := read(call("", nil), 200)
	if empty.Tasks == nil || empty.Objectives == nil || empty.Activity == nil {
		t.Fatal("expected empty arrays")
	}
	read(call("", doc{"kind": "task"}), 400)
	create := change("discovery", "task", 0, doc{"title": "Inventory", "evidence": "31 unknown", "refs": []string{"Application/orders#web"}})
	create["requestedProvider"] = "Claude"
	create["provider"] = "Codex"
	task := read(call("", create), 200).Tasks[0]
	if task.Version != 1 || task.Status != "Backlog" || task.Links == nil || task.DependsOn == nil {
		t.Fatalf("task defaults %+v", task)
	}
	read(call("", change("discovery", "task", 0, doc{"title": "Other"})), 409)
	pin := []workLink{{task.ID, 0}}
	estimate := read(call("", change("estimate", "objective", 0, doc{"title": "Estimate", "status": "Done", "criteria": "Identify unknowns", "evidence": "Discovery complete", "links": pin})), 200).Objectives[0]
	read(call("", change("new-import", "task", 1, doc{"id": task.ID, "evidence": "6 unknown"})), 200)
	inventory := read(call("", change("inventory", "objective", 0, doc{"title": "Confirm", "status": "Blocked", "blocker": "Six unknown", "links": pin})), 200).Activity[0].Item
	if estimate.Links[0].Version != 1 || inventory.Links[0].Version != 2 {
		t.Fatalf("incorrect pins %v %v", estimate, inventory)
	}
	// Two writers read version 2. Only one change and one event may commit.
	codes := make(chan int, 2)
	for _, priority := range []string{"High", "Low"} {
		go func() {
			codes <- call("", change(priority, "task", 2, doc{"id": task.ID, "priority": priority})).Code
		}()
	}
	results := []int{<-codes, <-codes}
	slices.Sort(results)
	if !slices.Equal(results, []int{200, 409}) {
		t.Fatal(results)
	}
	board := read(call("", create), 200) // retry the original create after edits
	if len(board.Tasks) != 1 || len(board.Activity) != 5 || board.Tasks[0].Version != 3 || board.Tasks[0].Evidence != "6 unknown" {
		t.Fatalf("retry or lost update %+v", board)
	}
	previous := board.Activity[4]
	if previous.Item.Evidence != "31 unknown" || previous.RequestedProvider != "Claude" || previous.Provider != "Codex" || previous.At.IsZero() {
		t.Fatalf("original evidence and assignment lost %+v", previous)
	}
	resume := read(call("?id="+estimate.ID, nil), 200)
	if len(resume.Objectives) != 1 || len(resume.Activity) != 4 || resume.Objectives[0].Links[0].Version != 1 || resume.Tasks[0].Priority != board.Tasks[0].Priority {
		t.Fatalf("resume must isolate objectives while sharing tasks %+v", resume)
	}
	read(call("?id=OBJ-9999", nil), 404)
	// Fail after the current-state write. Neither the edit nor its request ID
	// can survive a failed activity insert.
	if _, err := db.Exec(ctx, "ALTER TABLE atlas_work_activity ADD CONSTRAINT fail_event CHECK (request_id <> 'interrupt')"); err != nil {
		t.Fatal(err)
	}
	retry := change("interrupt", "task", 3, doc{"id": task.ID, "evidence": "2 unknown"})
	read(call("", retry), 503)
	unchanged := read(call("?id="+task.ID, nil), 200)
	if unchanged.Tasks[0].Version != 3 || unchanged.Tasks[0].Evidence != "6 unknown" || len(unchanged.Activity) != 3 {
		t.Fatalf("partial update after failed history insert %+v", unchanged)
	}
	if _, err := db.Exec(ctx, "ALTER TABLE atlas_work_activity DROP CONSTRAINT fail_event"); err != nil {
		t.Fatal(err)
	}
	if saved := read(call("", retry), 200); saved.Tasks[0].Version != 4 || saved.Activity[0].RequestID != "interrupt" {
		t.Fatal("retry failed after rollback")
	}
	// The catalog journal (atlas_decisions) lives on the separate Atlas DB
	// pool and service entirely; the build store never creates or sees it,
	// so work writes structurally cannot reach it.
	var catalogTable *string
	if err := db.QueryRow(ctx, "SELECT to_regclass('atlas_decisions')::text").Scan(&catalogTable); err != nil || catalogTable != nil {
		t.Fatalf("catalog table should not exist on the build store %v %v", err, catalogTable)
	}
}
