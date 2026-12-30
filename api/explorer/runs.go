package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type workedOn struct {
	ID      string `json:"id"`
	Version int    `json:"version"`
}

// One agent carrying out one request, as defined in design/AGENT_RUN_RECORD.md.
// Every value except the ID, version and times is declared by the caller.
type atlasRun struct {
	ID              string     `json:"id"`
	Version         int        `json:"version"`
	Recorder        string     `json:"recorder"`
	Client          string     `json:"client"`
	Agent           string     `json:"agent"`
	ParentRunID     string     `json:"parentRunId"`
	ContinuesRunID  string     `json:"continuesRunId"`
	SessionRef      string     `json:"sessionRef"`
	WorkedOn        []workedOn `json:"workedOn"`
	Status          string     `json:"status"`
	StartedAt       string     `json:"startedAt"`
	EndedAt         string     `json:"endedAt"`
	RequestedModel  string     `json:"requestedModel"`
	RequestedEffort string     `json:"requestedEffort"`
	Model           string     `json:"model"`
	Effort          string     `json:"effort"`
	Result          string     `json:"result"`
}

type runRequest struct {
	RequestID string                     `json:"requestId"`
	Expected  *int                       `json:"expected"`
	Run       map[string]json.RawMessage `json:"run"`
}

type itemRuns struct {
	CreatedFrom *atlasRun  `json:"createdFrom"`
	Runs        []atlasRun `json:"runs"`
}

var runStale = errors.New("Run changed. Read the latest version before retrying")
var runMissing = errors.New("Unknown run")
var runIDPattern = regexp.MustCompile(`^RUN-[1-9][0-9]{0,17}$`)
var sessionRefPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{0,200}$`)

func newRun() atlasRun { return atlasRun{Status: "Running", WorkedOn: []workedOn{}} }

// prepare applies the rules that need only the request and the current run.
// saveRun checks that the runs and work items it names exist.
func (req runRequest) prepare(current atlasRun) (atlasRun, error) {
	if *req.Expected != current.Version {
		return current, runStale
	}
	if current.Status != "Running" {
		return current, errors.New("An ended run cannot change")
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw(current), &fields); err != nil {
		return current, err
	}
	for k, v := range req.Run {
		if fields[k] == nil || string(v) == "null" {
			return current, errors.New("Unknown or null run field")
		}
	}
	maps.Copy(fields, req.Run)
	var run atlasRun
	patch := json.NewDecoder(bytes.NewReader(raw(fields)))
	patch.DisallowUnknownFields()
	if patch.Decode(&run) != nil || run.ID != current.ID || run.Version != current.Version ||
		run.StartedAt != current.StartedAt || run.EndedAt != current.EndedAt {
		return current, errors.New("Invalid run fields. Atlas sets the ID, version and times")
	}
	created := current.ID == ""
	switch {
	case run.Recorder != "helper" && run.Recorder != "session":
		return current, errors.New("Unknown recorder")
	case run.Client != "codex" && run.Client != "claude":
		return current, errors.New("Unknown client")
	case !slices.Contains([]string{"Running", "Finished", "Failed", "Stopped"}, run.Status):
		return current, errors.New("Unknown run status")
	case created && run.Status != "Running":
		return current, errors.New("A new run must be Running")
	case !sessionRefPattern.MatchString(run.SessionRef):
		return current, errors.New("sessionRef accepts up to 200 letters, digits, hyphens or underscores")
	case len(run.Result) > 2000:
		return current, errors.New("result accepts up to 2,000 bytes")
	case run.WorkedOn == nil:
		return current, errors.New("Use an array for workedOn")
	}
	for _, label := range []string{run.Agent, run.RequestedModel, run.RequestedEffort, run.Model, run.Effort} {
		if len(label) > 200 {
			return current, errors.New("Agent, model and effort accept up to 200 bytes each")
		}
	}
	if !created {
		for _, pair := range [][2]string{{current.Recorder, run.Recorder}, {current.Client, run.Client},
			{current.ParentRunID, run.ParentRunID}, {current.ContinuesRunID, run.ContinuesRunID},
			{current.RequestedModel, run.RequestedModel}, {current.RequestedEffort, run.RequestedEffort}} {
			if pair[0] != pair[1] {
				return current, errors.New("The recorder, client, earlier runs and requested settings are fixed")
			}
		}
		for _, pair := range [][2]string{{current.Agent, run.Agent}, {current.SessionRef, run.SessionRef},
			{current.Model, run.Model}, {current.Effort, run.Effort}} {
			if pair[0] != "" && pair[0] != pair[1] {
				return current, errors.New("agent, sessionRef, model and effort can be filled only once")
			}
		}
	}
	seen := map[string]bool{}
	for _, entry := range run.WorkedOn {
		if entry.ID == "" || entry.Version < 1 || seen[entry.ID] {
			return current, errors.New("Expected a distinct work item and version for each workedOn entry")
		}
		seen[entry.ID] = true
	}
	for _, entry := range current.WorkedOn {
		if !slices.Contains(run.WorkedOn, entry) {
			return current, errors.New("workedOn entries can be added but not removed or repinned")
		}
	}
	now := time.Now().UTC().Format(time.RFC3339)
	if created {
		run.StartedAt = now
	}
	if run.Status != "Running" {
		run.EndedAt = now
	}
	run.Version++
	return run, nil
}

func readRun(ctx context.Context, tx pgx.Tx, id string) (atlasRun, error) {
	var run atlasRun
	if !runIDPattern.MatchString(id) {
		return run, runMissing
	}
	err := tx.QueryRow(ctx, "SELECT body FROM atlas_runs WHERE id=$1", id).Scan(&run)
	if errors.Is(err, pgx.ErrNoRows) {
		err = runMissing
	}
	return run, err
}

func saveRun(ctx context.Context, tx pgx.Tx, req runRequest) (atlasRun, error) {
	run := newRun()
	// Serialize run writes, so only one of two competing ends is accepted.
	// Work writes take a different lock and only read this table.
	if _, err := tx.Exec(ctx, "LOCK TABLE atlas_runs IN SHARE ROW EXCLUSIVE MODE"); err != nil {
		return run, err
	}
	var same bool
	var id string
	err := tx.QueryRow(ctx, "SELECT request = $2::jsonb, run_id FROM atlas_run_activity WHERE request_id=$1", req.RequestID, req).Scan(&same, &id)
	if err == nil {
		if !same {
			return run, workDuplicate
		}
		return readRun(ctx, tx, id)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return run, err
	}
	if req.Run["id"] != nil && json.Unmarshal(req.Run["id"], &id) != nil {
		return run, &workInputError{errors.New("Expected a run ID")}
	}
	if id != "" {
		if run, err = readRun(ctx, tx, id); err != nil {
			return run, err
		}
	}
	if run, err = req.prepare(run); err != nil {
		return run, &workInputError{err}
	}
	if run.ID == "" {
		for _, earlier := range []string{run.ParentRunID, run.ContinuesRunID} {
			if earlier == "" {
				continue
			}
			if _, err := readRun(ctx, tx, earlier); err == runMissing {
				return run, &workInputError{errors.New("parentRunId and continuesRunId must name existing runs")}
			} else if err != nil {
				return run, err
			}
		}
		if err := tx.QueryRow(ctx, "SELECT 'RUN-' || nextval('atlas_run_number')::text").Scan(&run.ID); err != nil {
			return run, err
		}
	}
	// Work versions are consecutive, so every version up to the current one exists.
	for _, entry := range run.WorkedOn {
		var known bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM atlas_work WHERE id=$1 AND (body->>'version')::bigint >= $2)", entry.ID, entry.Version).Scan(&known); err != nil {
			return run, err
		}
		if !known {
			return run, &workInputError{errors.New("workedOn must name existing work items and versions")}
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO atlas_runs(body) VALUES ($1)
		ON CONFLICT(id) DO UPDATE SET body=excluded.body`, run); err != nil {
		return run, err
	}
	_, err = tx.Exec(ctx, "INSERT INTO atlas_run_activity(request, run) VALUES ($1,$2)", req, run)
	return run, err
}

// Runs that name the item, plus the specialists they dispatched. The limit
// counts top-level matches, so a run never loses some of its specialists.
func loadItemRuns(ctx context.Context, tx pgx.Tx, item string) (itemRuns, error) {
	result := itemRuns{Runs: []atlasRun{}}
	var origin string
	err := tx.QueryRow(ctx, "SELECT COALESCE(body->>'runId','') FROM atlas_work_activity WHERE item_id=$1 AND version=1", item).Scan(&origin)
	if errors.Is(err, pgx.ErrNoRows) {
		return result, workMissing
	}
	if err != nil {
		return result, err
	}
	if origin != "" {
		run, err := readRun(ctx, tx, origin)
		if err != nil {
			return result, err
		}
		result.CreatedFrom = &run
	}
	rows, err := tx.Query(ctx, `WITH RECURSIVE named AS (
			SELECT id, body->>'parentRunId' AS parent FROM atlas_runs
			WHERE body->'workedOn' @> jsonb_build_array(jsonb_build_object('id', $1::text))
		), heads AS (
			SELECT id FROM named WHERE parent NOT IN (SELECT id FROM named)
			ORDER BY length(id) DESC, id DESC LIMIT 50
		), tree AS (
			SELECT id FROM heads
			UNION SELECT r.id FROM atlas_runs r JOIN tree ON r.body->>'parentRunId' = tree.id
		)
		SELECT body FROM atlas_runs JOIN tree USING (id) ORDER BY length(id) DESC, id DESC`, item)
	if err != nil {
		return result, err
	}
	defer rows.Close()
	for rows.Next() {
		var run atlasRun
		if err := rows.Scan(&run); err != nil {
			return result, err
		}
		result.Runs = append(result.Runs, run)
	}
	return result, rows.Err()
}

func (s *atlasStore) commitRun(ctx context.Context, req runRequest) (atlasRun, error) {
	ctx, finish := startPhase(ctx, "run.transaction")
	var run atlasRun
	err := pgx.BeginFunc(ctx, s.build, func(tx pgx.Tx) error {
		var err error
		run, err = saveRun(ctx, tx, req)
		return err
	})
	finish(err)
	return run, textError(err)
}

// PostgreSQL class 22 is text it cannot hold, such as a NUL. Retrying the same
// request cannot help, so report bad input instead of unavailable storage.
func textError(err error) error {
	var data *pgconn.PgError
	if errors.As(err, &data) && strings.HasPrefix(data.Code, "22") {
		return &workInputError{errors.New("The request contains text Atlas cannot store")}
	}
	return err
}

func (s *atlasStore) runSnapshot(ctx context.Context, read func(pgx.Tx) error) error {
	ctx, finish := startPhase(ctx, "run.transaction")
	err := pgx.BeginTxFunc(ctx, s.build, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, read)
	finish(err)
	return textError(err)
}

func (api *atlasAPI) runsAPI(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	query := r.URL.Query()
	id, item := query.Get("id"), query.Get("item")
	var body any
	var err error
	switch {
	case r.Method == "POST":
		var req runRequest
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32*1024))
		dec.DisallowUnknownFields()
		if len(query) != 0 || dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF || req.Expected == nil || *req.Expected < 0 ||
			strings.TrimSpace(req.RequestID) == "" || len(req.RequestID) > 150 || len(req.Run) == 0 {
			err = &workInputError{errors.New("Expected requestId, expected version and run")}
			break
		}
		var run atlasRun
		run, err = api.store.commitRun(ctx, req)
		body = doc{"run": run}
	case id != "" && item == "":
		err = api.store.runSnapshot(ctx, func(tx pgx.Tx) error {
			run, err := readRun(ctx, tx, id)
			body = doc{"run": run}
			return err
		})
	case item != "" && id == "":
		err = api.store.runSnapshot(ctx, func(tx pgx.Tx) error {
			runs, err := loadItemRuns(ctx, tx, item)
			body = runs
			return err
		})
	default:
		err = &workInputError{errors.New("Set either id or item")}
	}
	writeWork(ctx, w, body, err, "Agent runs unavailable")
}
