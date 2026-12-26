package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"reflect"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

func writePromotion(ctx context.Context, tx pgx.Tx, seq int64, e *Entity, s doc, previous doc, pins productionPins, stamp time.Time) error {
	_, err := tx.Exec(ctx, "INSERT INTO atlas_production(sequence,effective_at,contract,state,previous,selections) VALUES ($1,$2,$3,$4,$5,$6)", seq, stamp, e.Key(), s["id"], raw(previous), raw(pins))
	return err
}

// Bootstrap the synthetic Orders demo at the accepted hybrid checkpoint only
// on a fresh store. A restart never overwrites an operator's selection.
func seedProduction(ctx context.Context, tx pgx.Tx, c Catalog) error {
	var populated bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM atlas_production)").Scan(&populated); err != nil || populated {
		return err
	}
	e := c["Contract/orders/1.0.0"]
	if e == nil {
		return nil
	}
	s := contractState(e, "S2", "")
	if s == nil {
		return nil
	}
	stamp := time.Now().UTC()
	pins, err := statePins(c, e, s, stamp)
	if err != nil {
		return err
	}
	if _, err = validateUnion(c, pins, pins); err != nil {
		return err
	}
	return writePromotion(ctx, tx, 1, e, s, doc{}, pins, stamp)
}

func contractAction(ctx context.Context, w http.ResponseWriter, r *http.Request, c Catalog, e *Entity, action string) bool {
	if action != "production" && action != "progress" && action != "compare" {
		return false
	}
	send := func(code int, v any) { w.WriteHeader(code); _ = json.NewEncoder(w).Encode(v) }
	fail := func(code int, msg string) bool { send(code, doc{"error": msg}); return true }
	unavailable := func(err error) bool {
		if errors.Is(err, stale) {
			return fail(409, stale.Error())
		}
		log.Print(err)
		return fail(503, "Production history unavailable")
	}
	q := r.URL.Query()
	if action == "compare" && r.Method == "GET" {
		view, err := c.effective(e.Key())
		if err != nil {
			return fail(400, err.Error())
		}
		e = &Entity{Specification: view.Specification}
		from := contractState(e, q.Get("from"), "baseline")
		to := contractState(e, q.Get("to"), "target")
		if from == nil || to == nil {
			return fail(400, "Choose two valid architecture states")
		}
		send(200, stateComparison(e, from, to))
		return true
	}
	var body doc
	state := q.Get("state")
	write := r.Method == "PUT"
	if write && action != "compare" {
		if e.Lifecycle["supersededBy"] != nil {
			return fail(409, "Superseded Contracts are read-only")
		}
		if action == "progress" {
			if err := transitionReadiness(c, e); err != nil {
				return fail(400, err.Error())
			}
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256*1024))
		if dec.Decode(&body) != nil || body == nil || dec.Decode(new(any)) != io.EOF {
			return fail(400, "Expected one JSON object")
		}
		if body["expected"] != e.Audit["sequence"] {
			return fail(409, stale.Error())
		}
		if action == "progress" {
			old := str(e.Lifecycle["implementationStatus"])
			next := str(body["implementationStatus"])
			if e.Lifecycle["status"] != "Published" || next == "" || map[string]string{"": "InProgress", "Planned": "InProgress", "InProgress": "Validating", "Validating": "Accepted"}[old] != next {
				return fail(400, "Select the next implementation status on an approved contract")
			}
			event := doc{"from": old, "to": next, "recordedAt": time.Now().UTC().Format(time.RFC3339Nano), "specificationDigest": specDigest(e)}
			if next == "Accepted" {
				state := str(body["state"])
				if state == "" {
					state = singleOption(e)
				}
				candidate := contractState(e, state, "")
				if state == "" || (candidate["role"] != "target" && !(candidate["role"] == "alternative" && candidate["decision"] == "selected")) {
					return fail(400, "Choose the target or a selected alternative for acceptance")
				}
				if issues := stateAcceptanceIssues(e, state); len(issues) > 0 {
					return fail(400, strings.Join(issues, ", "))
				}
				event["state"] = state
			}
			e.Lifecycle["implementationStatus"] = next
			e.Audit["progress"] = append(list(e.Audit["progress"]), event)
			if err := save(ctx, e, false); err != nil {
				return unavailable(err)
			}
			send(200, e)
			return true
		}
		state = str(body["state"])
		if state == "" || q.Has("asOf") {
			return fail(400, "Choose a state to promote now")
		}
	} else if action != "production" || r.Method != "GET" {
		return fail(405, "Unsupported operation")
	}
	s := contractState(e, state, "target")
	if state != "" && s == nil {
		return fail(400, "Unknown state")
	}
	if s == nil {
		s = contractState(e, "", "baseline")
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		return unavailable(err)
	}
	defer tx.Rollback(ctx)
	if write {
		// Also serialize cross-process promotions. Recheck the source revision's
		// sequence under the same lock as the previous selection and history append.
		if _, err = tx.Exec(ctx, "LOCK TABLE atlas_production IN SHARE ROW EXCLUSIVE MODE"); err != nil {
			return unavailable(err)
		}
		var expected int64
		if err = tx.QueryRow(ctx, "SELECT (body#>>'{audit,sequence}')::bigint FROM atlas_records WHERE kind=$1 AND id=$2 AND version=$3 FOR UPDATE", e.Kind, e.ID, e.Version).Scan(&expected); err != nil {
			return unavailable(err)
		}
		if expected != int64(number(body["expected"])) {
			return unavailable(stale)
		}
	}
	var at *time.Time
	if q.Has("asOf") {
		date, err := time.Parse(time.RFC3339Nano, q.Get("asOf"))
		if err != nil {
			return fail(400, "Expected RFC3339 asOf")
		}
		at = &date
	}
	rows, err := tx.Query(ctx, "SELECT sequence,effective_at,contract,state,previous,selections FROM atlas_production WHERE $1::timestamptz IS NULL OR effective_at <= $1 ORDER BY sequence", at)
	if err != nil {
		return unavailable(err)
	}
	history := []doc{}
	active := productionPins{}
	var seq int64
	for rows.Next() {
		var stamp time.Time
		var contract, id string
		var previous doc
		active = nil
		if err = rows.Scan(&seq, &stamp, &contract, &id, &previous, &active); err != nil {
			rows.Close()
			return unavailable(err)
		}
		history = append(history, doc{"sequence": seq, "effectiveAt": stamp, "contract": contract, "state": id, "previous": previous})
	}
	if err = rows.Err(); err != nil {
		return unavailable(err)
	}
	stamp := time.Now().UTC().Truncate(time.Microsecond)
	preview, previous, affected, problem := previewProduction(c, e, s, active, stamp)
	if write {
		if float64(seq) != body["sequence"] || !reflect.DeepEqual(previous, obj(body["previous"])) {
			return unavailable(stale)
		}
		if problem != nil {
			return fail(400, problem.Error())
		}
		seq++
		if err = writePromotion(ctx, tx, seq, e, s, previous, preview, stamp); err != nil {
			return unavailable(err)
		}
		if err = tx.Commit(ctx); err != nil {
			return unavailable(err)
		}
		history = append(history, doc{"sequence": seq, "effectiveAt": stamp, "contract": e.Key(), "state": s["id"], "previous": previous})
		active = preview
		preview, previous, affected, problem = previewProduction(c, e, s, active, stamp)
	}
	issues := []string{}
	if problem != nil {
		issues = append(issues, problem.Error())
	}
	links, err := productionLinks(c, active)
	if err != nil {
		return unavailable(err)
	}
	previewLinks, err := productionLinks(c, preview)
	if err != nil {
		issues = append(issues, err.Error())
	}
	comparisons, err := c.providerComparisons(s, active, q.Get("providerState"))
	if err != nil {
		return fail(400, err.Error())
	}
	send(200, doc{"providerComparisons": comparisons, "sequence": seq, "active": active.ordered(), "history": history, "state": s["id"], "preview": preview.ordered(), "links": links, "previewLinks": previewLinks, "previous": previous, "issues": issues, "affected": affected})
	return true
}
