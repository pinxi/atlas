package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

func TestRunValidation(t *testing.T) {
	running := atlasRun{ID: "RUN-1", Version: 2, Recorder: "helper", Client: "claude", Agent: "atlas_orchestrator",
		Status: "Running", StartedAt: "2030-01-01T10:00:00Z", WorkedOn: []workedOn{{"T-1", 2}}}
	ended := running
	ended.Status, ended.EndedAt = "Finished", "2030-01-01T10:04:00Z"
	base := func(extra doc) doc {
		run := doc{"recorder": "helper", "client": "claude"}
		for k, v := range extra {
			run[k] = v
		}
		return run
	}
	prepare := func(current atlasRun, run doc) (atlasRun, error) {
		req := runRequest{RequestID: "r", Expected: &current.Version}
		if err := json.Unmarshal(raw(run), &req.Run); err != nil {
			t.Fatal(err)
		}
		return req.prepare(current)
	}
	for _, example := range []struct {
		name    string
		current atlasRun
		run     doc
		valid   bool
	}{
		{"create", newRun(), base(nil), true},
		{"longest values", newRun(), base(doc{"sessionRef": strings.Repeat("a", 200), "result": strings.Repeat("a", 2000)}), true},
		{"no recorder", newRun(), doc{"client": "claude"}, false},
		{"unknown client", newRun(), base(doc{"client": "other"}), false},
		{"created ended", newRun(), base(doc{"status": "Finished"}), false},
		{"caller version", newRun(), base(doc{"version": 1}), false},
		{"caller start", newRun(), base(doc{"startedAt": "2030-01-01T10:00:00Z"}), false},
		{"caller end", newRun(), base(doc{"endedAt": "2030-01-01T10:00:00Z"}), false},
		{"unknown field", newRun(), base(doc{"prompt": "x"}), false},
		{"null field", newRun(), base(doc{"agent": nil}), false},
		{"long session", newRun(), base(doc{"sessionRef": strings.Repeat("a", 201)}), false},
		{"path as session", newRun(), base(doc{"sessionRef": "/tmp/session"}), false},
		{"long result in bytes", newRun(), base(doc{"result": strings.Repeat("é", 1001)}), false},
		{"unknown workedOn field", newRun(), base(doc{"workedOn": []doc{{"id": "T-1", "version": 1, "title": "x"}}}), false},
		{"no pinned version", newRun(), base(doc{"workedOn": []doc{{"id": "T-1"}}}), false},
		{"same item twice", newRun(), base(doc{"workedOn": []workedOn{{"T-1", 1}, {"T-1", 2}}}), false},
		{"fill and end", running, doc{"id": "RUN-1", "model": "m", "sessionRef": "s", "status": "Finished", "result": "Done"}, true},
		{"add item", running, doc{"id": "RUN-1", "workedOn": []workedOn{{"T-2", 1}, {"T-1", 2}}}, true},
		{"repin item", running, doc{"id": "RUN-1", "workedOn": []workedOn{{"T-1", 3}}}, false},
		{"remove item", running, doc{"id": "RUN-1", "workedOn": []workedOn{}}, false},
		{"refill agent", running, doc{"id": "RUN-1", "agent": "atlas_engineer"}, false},
		{"clear agent", running, doc{"id": "RUN-1", "agent": ""}, false},
		{"change client", running, doc{"id": "RUN-1", "client": "codex"}, false},
		{"late requested model", running, doc{"id": "RUN-1", "requestedModel": "m"}, false},
		{"late parent", running, doc{"id": "RUN-1", "parentRunId": "RUN-2"}, false},
		{"unknown status", running, doc{"id": "RUN-1", "status": "Done"}, false},
		{"change after end", ended, doc{"id": "RUN-1", "result": "x"}, false},
		{"reopen", ended, doc{"id": "RUN-1", "status": "Running"}, false},
	} {
		run, err := prepare(example.current, example.run)
		if (err == nil) != example.valid {
			t.Errorf("%s: %v", example.name, err)
		}
		if err == nil && (run.Version != example.current.Version+1 || run.StartedAt == "" || (run.EndedAt == "") != (run.Status == "Running")) {
			t.Errorf("%s: version or times %+v", example.name, run)
		}
	}
}

func TestRunStorage(t *testing.T) {
	db, handler := isolatedWork(t, buildSchema)
	ctx := context.Background()
	call := func(path string, body doc) *httptest.ResponseRecorder {
		method := "GET"
		if body != nil {
			method = "POST"
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(method, path, bytes.NewReader(raw(body))))
		return rec
	}
	read := func(rec *httptest.ResponseRecorder, status int, out any) {
		t.Helper()
		if rec.Code != status {
			t.Fatalf("expected %d received %d: %s", status, rec.Code, rec.Body)
		}
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
			t.Fatal(err)
		}
	}
	reject := func(status int, request string, expected int, run doc) {
		t.Helper()
		read(call("/api/runs", doc{"requestId": request, "expected": expected, "run": run}), status, &doc{})
	}
	save := func(request string, expected int, run doc) atlasRun {
		t.Helper()
		var out struct{ Run atlasRun }
		read(call("/api/runs", doc{"requestId": request, "expected": expected, "run": run}), 200, &out)
		return out.Run
	}
	work := func(status int, request, runID string, expected int, item doc) workBoard {
		t.Helper()
		var board workBoard
		read(call("/api/work", doc{"requestId": request, "actor": "test", "kind": "task", "expected": expected, "runId": runID, "item": item}), status, &board)
		return board
	}
	list := func(item string) itemRuns {
		t.Helper()
		var out itemRuns
		read(call("/api/runs?item="+item, nil), 200, &out)
		return out
	}

	// Create, replay and conflict.
	create := doc{"recorder": "helper", "client": "claude", "requestedModel": "m"}
	first := save("start", 0, create)
	if first.ID != "RUN-1" || first.Version != 1 || first.Status != "Running" || first.StartedAt == "" || first.EndedAt != "" || first.WorkedOn == nil {
		t.Fatalf("created run %+v", first)
	}
	reject(409, "start", 0, doc{"recorder": "session", "client": "claude"})
	reject(404, "unknown", 1, doc{"id": "RUN-99", "result": "x"})
	reject(400, "bad parent", 0, doc{"recorder": "helper", "client": "claude", "parentRunId": "RUN-99"})
	reject(400, "bad chain", 0, doc{"recorder": "helper", "client": "claude", "continuesRunId": "RUN-99"})
	reject(400, "nul", 0, doc{"recorder": "helper", "client": "claude", "result": "a\x00b"})

	// Work names the run that saved each version. Version 1 is Created from.
	task := work(200, "chat-1/1", first.ID, 0, doc{"title": "From chat"}).Tasks[0]
	board := work(200, "edit", "", 1, doc{"id": task.ID, "evidence": "x"})
	if board.Activity[0].RunID != "" || board.Activity[1].RunID != first.ID {
		t.Fatalf("activity run IDs %+v", board.Activity)
	}
	work(400, "bad run", "RUN-99", 0, doc{"title": "Unsaved"})
	work(400, "bad run", "x\x00", 0, doc{"title": "Unsaved"})
	manual := work(200, "manual", "", 0, doc{"title": "By hand"}).Tasks[1]

	// Pin the version the run read, fill each value once, then end once.
	reject(400, "future", 1, doc{"id": first.ID, "workedOn": []workedOn{{task.ID, 3}}})
	reject(400, "missing item", 1, doc{"id": first.ID, "workedOn": []workedOn{{"T-99", 1}}})
	pinned := save("pin", 1, doc{"id": first.ID, "workedOn": []workedOn{{task.ID, 1}}, "sessionRef": "session-1"})
	reject(409, "stale", 1, doc{"id": first.ID, "model": "m"})
	reject(400, "repin", 2, doc{"id": first.ID, "workedOn": []workedOn{{task.ID, 2}}})
	reject(400, "refill", 2, doc{"id": first.ID, "sessionRef": "session-2"})
	if pinned.Version != 2 || pinned.WorkedOn[0].Version != 1 {
		t.Fatalf("pinned run %+v", pinned)
	}
	codes := make(chan int, 2)
	for _, status := range []string{"Finished", "Stopped"} {
		go func() {
			codes <- call("/api/runs", doc{"requestId": "end-" + status, "expected": 2, "run": doc{"id": first.ID, "status": status}}).Code
		}()
	}
	results := []int{<-codes, <-codes}
	slices.Sort(results)
	if !slices.Equal(results, []int{200, 409}) {
		t.Fatal(results)
	}
	reject(400, "after end", 3, doc{"id": first.ID, "result": "late"})
	// Replaying the create returns the current run and adds nothing.
	replayed := save("start", 0, create)
	if replayed.Version != 3 || replayed.EndedAt == "" {
		t.Fatalf("replayed run %+v", replayed)
	}
	var one struct{ Run atlasRun }
	read(call("/api/runs?id=RUN-1", nil), 200, &one)
	if string(raw(one.Run)) != string(raw(replayed)) {
		t.Fatalf("read %+v", one.Run)
	}
	// Evidence is saved after the run ended.
	work(200, "evidence", first.ID, 2, doc{"id": task.ID, "evidence": "y"})

	// A specialist is listed with its parent even when it names no item.
	next := save("next", 0, doc{"recorder": "helper", "client": "claude", "continuesRunId": first.ID, "workedOn": []workedOn{{task.ID, 3}}})
	specialist := save("child", 0, doc{"recorder": "helper", "client": "claude", "parentRunId": next.ID})
	save("other", 0, doc{"recorder": "helper", "client": "claude"})
	found := list(task.ID)
	ids := []string{}
	for _, run := range found.Runs {
		ids = append(ids, run.ID)
	}
	if found.CreatedFrom == nil || found.CreatedFrom.ID != first.ID || !slices.Equal(ids, []string{specialist.ID, next.ID, first.ID}) {
		t.Fatalf("runs for the task %+v", found)
	}
	if none := list(manual.ID); none.CreatedFrom != nil || none.Runs == nil || len(none.Runs) != 0 {
		t.Fatalf("runs for manual work %+v", none)
	}
	for i := range 51 {
		save(fmt.Sprint("many-", i), 0, doc{"recorder": "session", "client": "codex", "workedOn": []workedOn{{manual.ID, 1}}})
	}
	if many := list(manual.ID).Runs; len(many) != 50 || len(many[0].ID) < len(many[49].ID) || many[0].ID <= many[1].ID {
		t.Fatalf("expected the newest 50 runs, received %d", len(many))
	}
	for path, status := range map[string]int{"?item=T-99": 404, "?item=%00": 400, "?id=RUN-99": 404, "?id=x": 404, "": 400, "?id=RUN-1&item=T-1": 400} {
		read(call("/api/runs"+path, nil), status, &doc{})
	}
	// A failed history insert leaves neither the change nor its request ID.
	if _, err := db.Exec(ctx, "ALTER TABLE atlas_run_activity ADD CONSTRAINT fail_run CHECK (request_id <> 'interrupt')"); err != nil {
		t.Fatal(err)
	}
	reject(503, "interrupt", 1, doc{"id": next.ID, "agent": "atlas_modeler"})
	if _, err := db.Exec(ctx, "ALTER TABLE atlas_run_activity DROP CONSTRAINT fail_run"); err != nil {
		t.Fatal(err)
	}
	if saved := save("interrupt", 1, doc{"id": next.ID, "agent": "atlas_modeler"}); saved.Version != 2 {
		t.Fatalf("retry after rollback %+v", saved)
	}
	// The catalog journal (atlas_decisions) lives on the separate Atlas DB
	// pool and service entirely; the build store never creates or sees it,
	// so run writes structurally cannot reach it.
	var catalogTable *string
	if err := db.QueryRow(ctx, "SELECT to_regclass('atlas_decisions')::text").Scan(&catalogTable); err != nil || catalogTable != nil {
		t.Fatalf("catalog table should not exist on the build store %v %v", err, catalogTable)
	}
}

// Work saved before runs existed must survive the schema change and replay.
func TestRunUpgrade(t *testing.T) {
	before, _, found := strings.Cut(buildSchema, "-- Agent runs")
	if !found {
		t.Fatal("cannot separate the earlier schema")
	}
	db, handler := isolatedWork(t, before)
	ctx := context.Background()
	request := `{"requestId":"old","actor":"test","kind":"task","summary":"","provider":"","model":"","effort":"","requestedProvider":"","requestedModel":"","requestedEffort":"","expected":0,"item":{"title":"Before runs"}}`
	item := `{"id":"T-1","version":1,"title":"Before runs","team":"Architecture","owner":"","priority":"Normal","status":"Backlog","criteria":"","description":"","evidence":"","nextAction":"","blocker":"","refs":[],"dependsOn":[],"links":[]}`
	if _, err := db.Exec(ctx, "INSERT INTO atlas_work(kind, body) VALUES ('task', $1)", item); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `INSERT INTO atlas_work_activity(request, body)
		VALUES ($1::jsonb, ($1::jsonb - 'expected') || jsonb_build_object('at', '2030-01-01T10:00:00Z', 'item', $2::jsonb))`, request, item); err != nil {
		t.Fatal(err)
	}
	for range 2 { // every API start applies the schema
		if _, err := db.Exec(ctx, buildSchema); err != nil {
			t.Fatal(err)
		}
	}
	for body, status := range map[string]int{
		request: 200,
		strings.Replace(request, `"expected"`, `"runId":"RUN-1","expected"`, 1): 409,
	} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest("POST", "/api/work", strings.NewReader(body)))
		if rec.Code != status || strings.Contains(rec.Body.String(), "runId") {
			t.Fatalf("expected %d received %d: %s", status, rec.Code, rec.Body)
		}
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest("GET", "/api/runs?item=T-1", nil))
	if rec.Code != 200 || strings.TrimSpace(rec.Body.String()) != `{"createdFrom":null,"runs":[]}` {
		t.Fatalf("runs for earlier work %d: %s", rec.Code, rec.Body)
	}
}
