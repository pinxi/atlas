package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func (api *atlasAPI) decisionAPI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	send := func(code int, value any) {
		_, finish := startPhase(r.Context(), "decision.encode")
		w.WriteHeader(code)
		finish(json.NewEncoder(w).Encode(value))
	}
	fail := func(code int, msg string) { send(code, doc{"error": msg}) }
	unavailable := func(err error) {
		if errors.Is(err, stale) {
			fail(409, stale.Error())
			return
		}
		telemetryLogger(r.Context()).ErrorContext(r.Context(), "Decision history unavailable")
		fail(503, "Decision history unavailable")
	}
	action := r.PathValue("action")
	read := r.Method == "GET"
	entity := r.PathValue("entity")
	if entity == "" && !read && (r.Method != "POST" || decisionStages[action] == "") {
		fail(405, "Unsupported decision operation")
		return
	}
	var req decisionRequest
	if !read && entity == "" {
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 512*1024))
		dec.DisallowUnknownFields()
		if dec.Decode(&req) != nil || dec.Decode(new(any)) != io.EOF {
			fail(400, "Expected a decision request")
			return
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	view := fullJournal
	if read && (r.URL.Path == "/api/explorer" || r.URL.Path == "/api/decisions") {
		view = explorerSummary
	}
	history, err := api.store.decisionHistory(ctx, view)
	if err != nil {
		unavailable(err)
		return
	}
	if r.URL.Path == "/api/health" {
		send(200, doc{"ready": true})
		return
	}
	if entity != "" {
		api.decisionEntity(w, r.WithContext(ctx), history, entity)
		return
	}
	if r.URL.Path == "/api/entities" || read && action == "catalog" {
		_, finish := startPhase(ctx, "decision.catalog")
		out := searchDecisionCatalog(history, r.URL.Query())
		finish(nil)
		if r.URL.Path == "/api/entities" {
			send(200, out["records"])
		} else {
			send(200, out)
		}
		return
	}
	if read && action == "evidence" {
		q := r.URL.Query()
		if q.Has("sequence") && q.Get("sequence") != strconv.Itoa(history[len(history)-1].Sequence) {
			fail(409, "Catalog changed. Refresh the selection.")
			return
		}
		evidence, problem := decisionEvidence(history, q.Get("subject"), q.Get("contract"))
		if problem != "" {
			fail(400, problem)
			return
		}
		send(200, evidence)
		return
	}
	if read && action == "roadmap" {
		send(200, decisionRoadmap(history, r.URL.Query()))
		return
	}
	if read && action == "" {
		_, finish := startPhase(ctx, "decision.catalog")
		out := explorerResponse(history, time.Now().UTC().Format(time.DateOnly))
		finish(nil)
		send(200, out)
		return
	}
	head := history[len(history)-1]
	live := head.Current
	if read {
		n, err := strconv.Atoi(action)
		if err != nil || n < 1 || n > len(history) {
			fail(404, "Unknown revision")
			return
		}
		// Replay only what was known at the time. For a release, compare
		// against the selection immediately before the atomic change.
		history = history[:n]
		head = history[n-1]
		if head.Edited != "" {
			send(200, doc{"sequence": n, "current": head.Current, "edited": head.Edited, "record": head.Current.Records[head.Edited]})
			return
		}
		req.Contract = head.Contract
		req.Baseline = contractSequence(req.Contract["baselineSequence"])
		if n == 1 {
			out := doc{"sequence": n, "baseline": 0, "current": head.Current, "target": head.Current, "contract": head.Contract, "changes": []doc{}, "issues": []string{}, "edges": decisionEdges(head.Current)}
			enrichDecision(out, history, head.Current, head.Current, head.Contract, read)
			send(200, out)
			return
		}
		live = history[n-2].Current
	} else {
		if req.Sequence != head.Sequence {
			unavailable(stale)
			return
		}
		if err := req.prepare(history, action); err != nil {
			fail(400, err.Error())
			return
		}
	}
	if req.Baseline < 1 || req.Baseline > len(history) {
		fail(400, "Unknown baseline")
		return
	}
	_, finishProposal := startPhase(ctx, "decision.proposal")
	out, next, issues := req.compare(history, live, read)
	finishProposal(nil)
	if !read && action != "preview" {
		if action != "save" && len(issues) > 0 {
			fail(422, strings.Join(issues, " · "))
			return
		}
		if action == "release" {
			head.Current = next
		}
		head.Contract = req.Contract
		head.Examples = nil
		head.Edited = ""
		head.Sequence++
		if err := api.store.appendDecision(ctx, req.Sequence, head); err != nil {
			unavailable(err)
			return
		}
	}
	out["sequence"], out["current"] = head.Sequence, head.Current
	send(200, out)
}
