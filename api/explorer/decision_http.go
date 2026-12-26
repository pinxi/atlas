package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"maps"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type decisionRequest struct {
	Sequence int `json:"sequence"`
	Baseline int `json:"baseline"`
	Contract doc `json:"contract"`
}

var decisionStages = map[string]string{
	"preview": "Assess", "save": "Assess", "build": "Build", "validate": "Validate", "release": "Released",
}

// The journal stores numbers as JSON. An agreement prepared in memory can
// also carry an integer before the next read normalizes it.
func contractSequence(v any) int {
	n, _ := strconv.Atoi(fmt.Sprint(v))
	return n
}

// An Assess revision captures its baseline once. Build freezes the authored
// terms and pin choices. Validate and Release re-evaluate the frozen agreement
// against the latest production selection without rewriting its baseline.
func (req *decisionRequest) prepare(history []decisionRevision, action string) error {
	c := maps.Clone(req.Contract)
	if hasExternalRecords(c) {
		return errors.New("Specify required checks only. Record actual decisions and evidence outside Atlas.")
	}
	if c["kind"] != "Contract" || !groupPattern.MatchString(str(c["id"])) || strings.TrimSpace(str(c["name"])) == "" || obj(c["specification"]) == nil {
		return errors.New("Expected a Contract with id, name and specification")
	}
	stage := decisionStages[action]
	if stage == "" {
		return errors.New("Unknown Contract stage")
	}
	version := "1"
	if c["version"] != nil {
		version = fmt.Sprint(c["version"])
	}
	c["version"] = version

	var latest, matching doc
	for _, rev := range history {
		if rev.Contract["id"] != c["id"] {
			continue
		}
		latest = rev.Contract
		if version == fmt.Sprint(latest["version"]) {
			matching = latest
		}
	}
	baseline := history[len(history)-1].Sequence
	if matching != nil {
		baseline = contractSequence(matching["baselineSequence"])
	}
	if baseline < 1 || (req.Baseline != 0 && req.Baseline != baseline) {
		return errors.New("Use the captured baseline for an existing Contract or the current selection for a new revision")
	}
	req.Baseline = baseline

	status := str(obj(matching["lifecycle"])["status"])
	if action == "validate" || action == "release" || action == "preview" && matching != nil && status != "Assess" {
		if action != "preview" {
			expected := "Build"
			if action == "release" {
				expected = "Validate"
			}
			if status != expected || latest["version"] != matching["version"] {
				return errors.New("The latest Contract revision must be in " + expected)
			}
		}
		// JSON comparison also handles int and float64 representations of
		// the same sequence number in a round trip through the API.
		if !bytes.Equal(raw(c), raw(matching)) {
			return errors.New("The Contract differs from the frozen agreement. Create a new revision to change it.")
		}
		if action == "preview" {
			stage = status
		}
	} else {
		expected := contractSequence(latest["version"])
		if obj(latest["lifecycle"])["status"] != "Assess" {
			expected++
		}
		if version != strconv.Itoa(expected) {
			return errors.New("Expected Contract version " + strconv.Itoa(expected))
		}
		delete(c, "comparisonDate")
		if action == "build" {
			c["comparisonDate"] = time.Now().UTC().Format(time.DateOnly)
		}
	}
	c["baselineSequence"] = baseline
	c["lifecycle"] = doc{"status": stage}
	req.Contract = c
	return nil
}

func decisionAPI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	send := func(code int, value doc) { w.WriteHeader(code); _ = json.NewEncoder(w).Encode(value) }
	fail := func(code int, msg string) { send(code, doc{"error": msg}) }
	unavailable := func(err error) {
		if errors.Is(err, stale) {
			fail(409, stale.Error())
			return
		}
		log.Printf("decisions: %v", err)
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
	lock.Lock()
	defer lock.Unlock()
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	history, err := decisionHistory(ctx)
	if err != nil {
		unavailable(err)
		return
	}
	head := history[len(history)-1]
	live := head.Current
	if r.URL.Path == "/api/health" {
		send(200, doc{"ready": true})
		return
	}
	if entity != "" {
		decisionEntity(w, r.WithContext(ctx), history, entity)
		return
	}
	if r.URL.Path == "/api/entities" {
		_ = json.NewEncoder(w).Encode(searchDecisionCatalog(history, r.URL.Query())["records"])
		return
	}
	if read && action == "catalog" {
		send(200, searchDecisionCatalog(history, r.URL.Query()))
		return
	}
	if read && action == "roadmap" {
		send(200, decisionRoadmap(history, r.URL.Query()))
		return
	}
	if read && action == "" {
		summaries := make([]doc, 0, len(history))
		for _, rev := range history {
			if rev.Contract == nil {
				continue
			}
			summaries = append(summaries, doc{"sequence": rev.Sequence, "contract": rev.Contract})
		}
		out := searchDecisionCatalog(history, nil)
		out["conditions"] = policyConditions(live, time.Now().UTC().Format(time.DateOnly))
		_, out["coverage"] = selectionCoverage(live)
		out["current"], out["history"], out["examples"], out["streams"] = live, summaries, history[0].Examples, streams
		send(200, out)
		return
	}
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
	next, changes, issues := proposal(history[req.Baseline-1].Current, live, req.Contract)
	if changes == nil {
		changes = []doc{}
	}
	if issues == nil {
		issues = []string{}
	}
	out := doc{"baseline": req.Baseline, "contract": req.Contract, "target": next, "changes": changes, "issues": issues, "edges": decisionEdges(next)}
	enrichDecision(out, history, live, next, req.Contract, read)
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
		if err := appendDecision(ctx, req.Sequence, head); err != nil {
			unavailable(err)
			return
		}
	}
	out["sequence"], out["current"] = head.Sequence, head.Current
	send(200, out)
}
