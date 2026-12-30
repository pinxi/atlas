package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// A link selects the task revision that informed this objective. The task
// itself (owner, priority and current status) remains shared.
type workLink struct {
	TaskID  string `json:"taskId"`
	Version int    `json:"version"`
}

type workItem struct {
	ID          string     `json:"id"`
	Version     int        `json:"version"`
	Title       string     `json:"title"`
	Team        string     `json:"team"`
	Owner       string     `json:"owner"`
	Priority    string     `json:"priority"`
	Status      string     `json:"status"`
	Criteria    string     `json:"criteria"`
	Description string     `json:"description"`
	Evidence    string     `json:"evidence"`
	NextAction  string     `json:"nextAction"`
	Blocker     string     `json:"blocker"`
	Refs        []string   `json:"refs"`
	DependsOn   []string   `json:"dependsOn"`
	Links       []workLink `json:"links"`
}

// These are declared labels, not authenticated identities. Missing runtime
// details stay empty rather than being inferred from the requested settings.
type workEvent struct {
	RequestID         string `json:"requestId"`
	Actor             string `json:"actor"`
	Kind              string `json:"kind"`
	Summary           string `json:"summary"`
	Provider          string `json:"provider"`
	Model             string `json:"model"`
	Effort            string `json:"effort"`
	RequestedProvider string `json:"requestedProvider"`
	RequestedModel    string `json:"requestedModel"`
	RequestedEffort   string `json:"requestedEffort"`
	// Omitted when empty, so requests saved before runs existed still replay.
	RunID string `json:"runId,omitempty"`
}

type workRequest struct {
	workEvent
	Expected *int                       `json:"expected"`
	Item     map[string]json.RawMessage `json:"item"`
}

type workActivity struct {
	workEvent
	At   time.Time `json:"at"`
	Item workItem  `json:"item"`
}

type workBoard struct {
	Objectives []workItem     `json:"objectives"`
	Tasks      []workItem     `json:"tasks"`
	Activity   []workActivity `json:"activity"`
}

var workStale = errors.New("Work item changed. Read the latest version before retrying")
var workDuplicate = errors.New("Request ID already used for a different change")
var workMissing = errors.New("Unknown work item")

func (req workRequest) prepare(items map[string]workItem) (workItem, error) {
	item := workItem{Team: "Architecture", Priority: "Normal", Status: "Backlog",
		Refs: []string{}, DependsOn: []string{}, Links: []workLink{}}
	var id string
	if req.Item["id"] != nil && json.Unmarshal(req.Item["id"], &id) != nil {
		return item, errors.New("Expected a work item ID")
	}
	if id != "" {
		current, ok := items[id]
		if !ok || (req.Kind == "task") != strings.HasPrefix(id, "T-") {
			return item, workMissing
		}
		item = current
	}
	if *req.Expected != item.Version {
		return item, workStale
	}
	// Merge top-level fields only. A replacement link must never inherit
	// another link's evidence version from a reused slice.
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw(item), &fields); err != nil {
		return item, err
	}
	for k, v := range req.Item {
		if fields[k] == nil || string(v) == "null" {
			return item, errors.New("Unknown or null work item field")
		}
	}
	maps.Copy(fields, req.Item)
	item = workItem{}
	patch := json.NewDecoder(bytes.NewReader(raw(fields)))
	patch.DisallowUnknownFields()
	if err := patch.Decode(&item); err != nil || item.ID != id || item.Version != *req.Expected {
		return item, errors.New("Invalid work item fields or version")
	}
	item.Title = strings.TrimSpace(item.Title)
	switch {
	case item.Title == "":
		return item, errors.New("A title is required")
	case item.Team != "Architecture" && item.Team != "Development":
		return item, errors.New("Unknown team")
	case !slices.Contains([]string{"Low", "Normal", "High"}, item.Priority):
		return item, errors.New("Unknown priority")
	case !slices.Contains([]string{"Backlog", "Ready", "In progress", "Blocked", "Verification", "Done", "Cancelled"}, item.Status):
		return item, errors.New("Unknown status")
	case item.Status == "Done" && (strings.TrimSpace(item.Criteria) == "" || strings.TrimSpace(item.Evidence) == ""):
		return item, errors.New("Done requires acceptance criteria and evidence")
	case item.Status == "Blocked" && strings.TrimSpace(item.Blocker) == "":
		return item, errors.New("Describe the blocker")
	case item.Refs == nil || item.DependsOn == nil || item.Links == nil:
		return item, errors.New("Use arrays for references, dependencies and links")
	case req.Kind == "task" && len(item.Links) != 0:
		return item, errors.New("Only objectives can pin task evidence")
	case req.Kind == "objective" && len(item.DependsOn) != 0:
		return item, errors.New("Use links to connect objectives to tasks")
	}
	seen := map[string]bool{}
	for i, link := range item.Links {
		task := items[link.TaskID]
		if task.ID == "" || !strings.HasPrefix(task.ID, "T-") || seen[task.ID] || link.Version < 0 || link.Version > task.Version {
			return item, errors.New("Expected a distinct existing task and evidence version for each link")
		}
		seen[task.ID] = true
		if link.Version == 0 {
			item.Links[i].Version = task.Version
		}
	}
	for _, id := range item.DependsOn {
		task := items[id]
		if task.ID == "" || !strings.HasPrefix(id, "T-") || seen[id] {
			return item, errors.New("Dependencies must be distinct existing tasks")
		}
		if item.Status == "Done" && task.Status != "Done" {
			return item, fmt.Errorf("Dependency %s is incomplete", id)
		}
		seen[id] = true
	}
	if item.ID != "" && workClosure(items, item.DependsOn)[item.ID] {
		return item, errors.New("A task cannot depend on itself, even indirectly")
	}
	item.Version++
	return item, nil
}

func readWork(ctx context.Context, tx pgx.Tx) (map[string]workItem, error) {
	rows, err := tx.Query(ctx, "SELECT body FROM atlas_work")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := map[string]workItem{}
	for rows.Next() {
		var item workItem
		if err := rows.Scan(&item); err != nil {
			return nil, err
		}
		items[item.ID] = item
	}
	return items, rows.Err()
}

func saveWork(ctx context.Context, tx pgx.Tx, req workRequest) error {
	// Serialize edits to the small personal workspace, including simultaneous
	// changes at opposite ends of a dependency. Catalog writes stay independent.
	if _, err := tx.Exec(ctx, "LOCK TABLE atlas_work IN SHARE ROW EXCLUSIVE MODE"); err != nil {
		return err
	}
	var same bool
	err := tx.QueryRow(ctx, "SELECT request = $2::jsonb FROM atlas_work_activity WHERE request_id=$1", req.RequestID, req).Scan(&same)
	if err == nil {
		if !same {
			return workDuplicate
		}
		return nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if req.RunID != "" {
		if _, err := readRun(ctx, tx, req.RunID); err == runMissing {
			return &workInputError{errors.New("runId must name an existing run")}
		} else if err != nil {
			return err
		}
	}
	items, err := readWork(ctx, tx)
	if err != nil {
		return err
	}
	item, err := req.prepare(items)
	if err != nil {
		return &workInputError{err}
	}
	if item.ID == "" {
		prefix := "T-"
		if req.Kind == "objective" {
			prefix = "OBJ-"
		}
		if err := tx.QueryRow(ctx, "SELECT $1::text || nextval('atlas_work_number')::text", prefix).Scan(&item.ID); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO atlas_work(kind, body) VALUES ($1,$2)
		ON CONFLICT(id) DO UPDATE SET body=excluded.body`, req.Kind, item); err != nil {
		return err
	}
	event := workActivity{req.workEvent, time.Now().UTC(), item}
	_, err = tx.Exec(ctx, "INSERT INTO atlas_work_activity(request, body) VALUES ($1,$2)", req, event)
	return err
}

type workInputError struct{ error }

func loadWork(ctx context.Context, tx pgx.Tx, id string) (workBoard, error) {
	board := workBoard{Objectives: []workItem{}, Tasks: []workItem{}, Activity: []workActivity{}}
	items, err := readWork(ctx, tx)
	if err != nil {
		return board, err
	}
	var selected map[string]bool
	if id != "" {
		if _, ok := items[id]; !ok {
			return board, workMissing
		}
		selected = workClosure(items, []string{id})
	}
	ids := []string{}
	for key := range items {
		if selected == nil || selected[key] {
			ids = append(ids, key)
		}
	}
	slices.Sort(ids)
	for _, key := range ids {
		if strings.HasPrefix(key, "T-") {
			board.Tasks = append(board.Tasks, items[key])
		} else {
			board.Objectives = append(board.Objectives, items[key])
		}
	}
	rows, err := tx.Query(ctx, "SELECT body FROM atlas_work_activity WHERE item_id=ANY($1) ORDER BY event_id DESC", ids)
	if err != nil {
		return board, err
	}
	defer rows.Close()
	for rows.Next() {
		var event workActivity
		if err := rows.Scan(&event); err != nil {
			return board, err
		}
		board.Activity = append(board.Activity, event)
	}
	return board, rows.Err()
}

func (s *atlasStore) commitWork(ctx context.Context, req workRequest) error {
	ctx, finish := startPhase(ctx, "work.transaction")
	err := pgx.BeginFunc(ctx, s.build, func(tx pgx.Tx) error { return saveWork(ctx, tx, req) })
	finish(err)
	return textError(err)
}

func (s *atlasStore) workSnapshot(ctx context.Context, id string) (workBoard, error) {
	opts := pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}
	ctx, finish := startPhase(ctx, "work.transaction")
	var board workBoard
	err := pgx.BeginTxFunc(ctx, s.build, opts, func(tx pgx.Tx) error {
		var err error
		board, err = loadWork(ctx, tx, id)
		return err
	})
	finish(err)
	return board, err
}

func (api *atlasAPI) workAPI(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	var err error
	id := r.URL.Query().Get("id")
	if r.Method == "POST" {
		if id != "" {
			writeWork(ctx, w, nil, &workInputError{errors.New("Set item.id in the body when updating work")}, "")
			return
		}
		var req workRequest
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128*1024))
		dec.DisallowUnknownFields()
		if dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF || req.Expected == nil || *req.Expected < 0 ||
			strings.TrimSpace(req.RequestID) == "" || len(req.RequestID) > 150 || strings.TrimSpace(req.Actor) == "" ||
			(req.Kind != "task" && req.Kind != "objective") || len(req.Item) == 0 {
			writeWork(ctx, w, nil, &workInputError{errors.New("Expected requestId, actor, kind (task or objective), expected version and item")}, "")
			return
		}
		err = api.store.commitWork(ctx, req)
	}
	var board workBoard
	if err == nil {
		board, err = api.store.workSnapshot(ctx, id)
	}
	writeWork(ctx, w, board, err, "Task workspace unavailable")
}

// Send the body, or a fixed message that never repeats stored content.
func writeWork(ctx context.Context, w http.ResponseWriter, body any, err error, unavailable string) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	fail := func(status int, message string) {
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(doc{"error": message})
	}
	var input *workInputError
	if errors.As(err, &input) {
		err = input.error
	}
	switch {
	case err == nil:
		_ = json.NewEncoder(w).Encode(body)
	case err == workStale || err == runStale || err == workDuplicate:
		fail(409, err.Error())
	case err == workMissing || err == runMissing:
		fail(404, err.Error())
	case input != nil:
		fail(400, err.Error())
	default:
		telemetryLogger(ctx).ErrorContext(ctx, unavailable)
		fail(503, unavailable)
	}
}

// Follow prerequisites only. A shared task does not pull other objectives
// into the requested resume context.
func workClosure(items map[string]workItem, ids []string) map[string]bool {
	seen := map[string]bool{}
	var visit func(string)
	visit = func(id string) {
		if seen[id] {
			return
		}
		seen[id] = true
		for _, link := range items[id].Links {
			visit(link.TaskID)
		}
		for _, dep := range items[id].DependsOn {
			visit(dep)
		}
	}
	for _, id := range ids {
		visit(id)
	}
	return seen
}
