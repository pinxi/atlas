package main

import (
	"bytes"
	"errors"
	"fmt"
	"maps"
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

// Compare against the request's snapshot. Only appendDecision can publish a
// result, and only if that same sequence is still current.
func (req decisionRequest) compare(history []decisionRevision, live architecture, historical bool) (doc, architecture, []string) {
	next, changes, issues := proposal(history[req.Baseline-1].Current, live, req.Contract)
	if changes == nil {
		changes = []doc{}
	}
	if issues == nil {
		issues = []string{}
	}
	out := doc{"baseline": req.Baseline, "contract": req.Contract, "target": next, "changes": changes, "issues": issues, "edges": decisionEdges(next)}
	enrichDecision(out, history, live, next, req.Contract, historical)
	return out, next, issues
}
