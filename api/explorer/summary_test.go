package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

func TestWorkSummaryMeasures(t *testing.T) {
	now := time.Date(2030, 1, 15, 12, 0, 0, 0, time.UTC)
	task := func(id, status string, refs []string, depends ...string) workItem {
		return workItem{ID: id, Title: "Task " + id, Status: status, Refs: refs, DependsOn: depends, NextAction: "Next " + id}
	}
	ask := []string{needsUser}
	blocked := task("T-3", "Blocked", ask, "T-1")
	blocked.Blocker = "Which limit?"
	board := workBoard{Tasks: []workItem{
		task("T-1", "Done", nil), task("T-2", "Backlog", ask), blocked, task("T-4", "Backlog", nil, "T-3"),
		task("T-5", "Ready", nil, "T-4"), task("T-6", "Backlog", nil, "T-1"), task("T-7", "Cancelled", ask, "T-3"),
		task("T-8", "Done", ask), task("T-9", "Verification", nil, "T-3"),
	}, Objectives: []workItem{
		{ID: "OBJ-1", Status: "In progress", Links: []workLink{{"T-1", 1}, {"T-3", 1}, {"T-7", 1}}},
		{ID: "OBJ-2", Status: "Done", Refs: ask}, {ID: "OBJ-3", Status: "Backlog"},
	}}
	event := func(daysAgo int, item workItem) {
		// Activity is stored newest first.
		board.Activity = append([]workActivity{{At: now.AddDate(0, 0, -daysAgo), Item: item}}, board.Activity...)
	}
	event(20, task("T-8", "Done", nil)) // Outside the period, and later edits do not complete it again.
	event(9, task("T-3", "Backlog", ask))
	event(8, task("T-3", "Backlog", nil)) // Answered once, then asked again.
	event(6, blocked)
	event(5, task("T-2", "Backlog", ask))
	event(4, task("T-1", "Done", nil))
	event(3, task("T-1", "In progress", nil))
	event(2, task("T-1", "Done", nil)) // Reopened and finished again is still one task.
	event(1, task("T-8", "Done", ask))
	event(1, blocked)

	got := summarizeWork(board, now, 7)
	if want := map[string]int{"Not started": 2, "Waiting": 2, "Blocked": 1, "Verification": 1}; got.Open != 6 || !reflect.DeepEqual(got.States, want) {
		t.Errorf("open %d states %v", got.Open, got.States)
	}
	if got.Completed != 1 {
		t.Errorf("completed %d", got.Completed)
	}
	if want := []userRequest{
		{"T-3", "task", "Task T-3", "Which limit?", 3, now.AddDate(0, 0, -6)},
		{"T-2", "task", "Task T-2", "Next T-2", 0, now.AddDate(0, 0, -5)},
	}; !reflect.DeepEqual(got.NeedsUser, want) {
		t.Errorf("needs user %+v", got.NeedsUser)
	}
	if want := []objectiveProgress{{"OBJ-1", "", "In progress", 1, 2, []string{"T-3"}}, {"OBJ-3", "", "Backlog", 0, 0, []string{}}}; !reflect.DeepEqual(got.Objectives, want) {
		t.Errorf("objectives %+v", got.Objectives)
	}
}

func TestSessionSummary(t *testing.T) {
	from := time.Date(2030, 1, 8, 0, 0, 0, 0, time.UTC)
	full := usage{1, 1, 100, 60, 10, 30}
	got := summarizeSessions([]devSession{
		{"claude", "atlas_test", "2030-01-09T00:00:00+00:00", []string{"T-1@1", "T-1@2", "T-2@1"}, full},
		{"codex", "atlas_test", "2030-01-09T00:00:00Z", []string{"T-1@2"}, usage{WithTime: 1, Seconds: 5}},
		{"claude", "", "2030-01-10T00:00:00Z", nil, usage{}},
		{"claude", "atlas_test", "2030-01-01T00:00:00Z", []string{"T-1@1"}, full},
	}, from, from, map[string]string{"T-1": "First"})
	if got.Recorded != 3 || got.usage != (usage{1, 2, 100, 60, 10, 35}) {
		t.Errorf("totals %d %+v", got.Recorded, got.usage)
	}
	if want := []usageGroup{
		{"T-1", "First", 2, 1, usage{1, 2, 100, 60, 10, 35}}, {"T-2", "", 1, 1, full}, {"", "", 1, 0, usage{}},
	}; !reflect.DeepEqual(got.Task, want) {
		t.Errorf("tasks %+v", got.Task)
	}
	if len(got.Role) != 2 || len(got.Client) != 2 || got.Client[1].WithTokens != 0 {
		t.Errorf("role %+v client %+v", got.Role, got.Client)
	}
}

func TestLimitSummary(t *testing.T) {
	now := time.Date(2030, 1, 15, 12, 0, 0, 0, time.UTC)
	at := func(minutes int) *time.Time { value := now.Add(time.Duration(minutes) * time.Minute); return &value }
	used := func(value float64) *float64 { return &value }
	got := summarizeLimits([]devLimit{
		{"claude", "5-hour", used(90), at(0), at(-30)}, // Reset exactly now.
		{"claude", "7-day", used(5), at(60), at(-30)},
		{"claude", "7-day, Model", used(0), nil, at(-30)},
		{"other", "7-day", used(1), at(60), at(-1)},
	}, now)
	if want := []clientLimits{
		{"claude", at(-30), false, []limitWindow{{"5-hour", nil, at(0)}, {"7-day", used(5), at(60)}, {"7-day, Model", used(0), nil}}},
		{"codex", nil, false, []limitWindow{}},
	}; !reflect.DeepEqual(got, want) {
		t.Errorf("limits %+v", got)
	}
	if got := summarizeLimits([]devLimit{{"codex", "7-day", used(5), at(60), at(-31)}}, now); !got[1].Stale || *got[1].Windows[0].UsedPercent != 5 {
		t.Errorf("a 31 minute old reading gave %+v", got[1])
	}
}

func TestWorkSummaryStorage(t *testing.T) {
	pool, _ := isolatedWork(t, buildSchema)
	api := &atlasAPI{store: atlasStore{build: pool}}
	read := func(query string, status int) (workSummary, string) {
		t.Helper()
		rec := httptest.NewRecorder()
		api.routes().ServeHTTP(rec, httptest.NewRequest("GET", "/api/work/summary"+query, nil))
		var out workSummary
		if rec.Code != status || json.Unmarshal(rec.Body.Bytes(), &out) != nil {
			t.Fatalf("%s: %d %s", query, rec.Code, rec.Body)
		}
		return out, rec.Body.String()
	}
	for _, query := range []string{"?days=0", "?days=91", "?days=x"} {
		read(query, 400)
	}
	if out, _ := read("", 200); out.Days != 7 || out.Sessions != nil || out.Limits != nil || out.SessionsGap != "off" || out.Work.Open != 0 {
		t.Errorf("empty workspace %+v", out)
	}

	// Runs: all that are Running, and those that ended in the period.
	run := func(body doc) {
		t.Helper()
		if _, err := pool.Exec(context.Background(), "INSERT INTO atlas_runs(body) VALUES ($1)", body); err != nil {
			t.Fatal(err)
		}
	}
	when := func(hours int) string {
		return time.Now().UTC().Add(time.Duration(-hours) * time.Hour).Format(time.RFC3339)
	}
	record := func(id, status, ended string) doc {
		return doc{"id": id, "version": 1, "recorder": "helper", "client": "claude", "agent": "atlas_test", "parentRunId": "", "status": status,
			"workedOn": []workedOn{{"T-1", 2}}, "startedAt": when(900), "endedAt": ended, "sessionRef": "secret-ref", "result": "secret result"}
	}
	run(record("RUN-1", "Running", ""))
	run(record("RUN-2", "Finished", when(24*8)))
	for i, status := range []string{"Finished", "Failed", "Stopped", "Finished", "Finished", "Finished"} {
		run(record(fmt.Sprint("RUN-", i+3), status, when(20-i)))
	}
	run(record("RUN-10", "Running", ""))
	out, body := read("", 200)
	ids := func(runs []runState) (ids []string) {
		for _, r := range runs {
			ids = append(ids, r.ID)
		}
		return
	}
	if !reflect.DeepEqual(ids(out.Runs.Running), []string{"RUN-10", "RUN-1"}) || !reflect.DeepEqual(out.Runs.Running[1].WorkedOn, []workedOn{{"T-1", 2}}) {
		t.Errorf("running %+v", out.Runs.Running)
	}
	if !reflect.DeepEqual(out.Runs.Ended, map[string]int{"Finished": 4, "Failed": 1, "Stopped": 1}) ||
		!reflect.DeepEqual(ids(out.Runs.Recent), []string{"RUN-8", "RUN-7", "RUN-6", "RUN-5", "RUN-4"}) {
		t.Errorf("ended %+v recent %v", out.Runs.Ended, ids(out.Runs.Recent))
	}
	if strings.Contains(body, "secret") {
		t.Errorf("unexpected run detail in %s", body)
	}

	// Without the development graph Tasks still answer, and usage is a gap.
	ctx := context.Background()
	connect := func(url string) neo4j.DriverWithContext {
		driver, err := neo4j.NewDriverWithContext(url, neo4j.NoAuth())
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { driver.Close(ctx) })
		return driver
	}
	api.development = connect("bolt://127.0.0.1:1")
	start := time.Now()
	if out, _ := read("", 200); out.Sessions != nil || out.Limits != nil || out.SessionsGap != "unavailable" || time.Since(start) > 5*time.Second {
		t.Errorf("unreachable graph %+v after %s", out, time.Since(start))
	}

	api.development = connect("bolt://graph:7687")
	if out, _ := read("", 200); out.SessionsGap != "unavailable" {
		t.Errorf("a graph without a refresh gave %+v", out)
	}
	cypher := func(query string, params map[string]any) {
		t.Helper()
		if _, err := neo4j.ExecuteQuery(ctx, api.development, query, params, neo4j.EagerResultTransformer); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() { cypher("MATCH (n:Dev) DETACH DELETE n", nil) })
	at := time.Now().UTC().Add(-time.Hour).Format(time.RFC3339)
	cypher(`CREATE (:Dev:Sync {at:$at}), (:Dev:Session {name:'claude/secret-session', client:'claude', role:'atlas_test', startedAt:$at,
			seconds:12.5, requests:2, inputTokens:100, cachedTokens:40, outputTokens:7, costUsd:0.5})-[:WORKED_ON]->(:Dev:Revision {name:'T-1@1'}),
		(:Dev:Session {name:'codex/warm-up', client:'codex', role:'atlas_test', startedAt:$at, seconds:3, requests:0, inputTokens:0, cachedTokens:0, outputTokens:0}),
		(:Dev:Limit {client:'codex', window:'7-day', order:0, usedPercent:15, readAt:$at}),
		(:Dev:Session {name:'claude/desktop', client:'claude', startedAt:$at, seconds:900})`, map[string]any{"at": at})
	out, body = read("", 200)
	if out.Sessions == nil || out.Sessions.Recorded != 3 || out.Sessions.usage != (usage{1, 2, 100, 40, 7, 15.5}) || out.Sessions.ReadAt.Format(time.RFC3339) != at {
		t.Errorf("sessions %+v", out.Sessions)
	}
	if len(out.Limits) != 2 || out.Limits[0].ReadAt != nil || !out.Limits[1].Stale || *out.Limits[1].Windows[0].UsedPercent != 15 {
		t.Errorf("limits %+v", out.Limits)
	}
	// Session IDs are not needed, and the user removed cost.
	if strings.Contains(body, "secret-session") || strings.Contains(strings.ToLower(body), "cost") {
		t.Errorf("unexpected detail in %s", body)
	}
}
