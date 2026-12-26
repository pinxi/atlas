package main

import (
	"encoding/json"
	"time"
)

type architecture struct {
	Scopes          map[string][]string `json:"scopes"`
	Records         map[string]doc      `json:"records"`
	Implementations map[string]doc      `json:"implementations"`
	Bindings        map[string]doc      `json:"bindings"`
	Origins         map[string]string   `json:"origins"`
}
type decisionRevision struct {
	Sequence int          `json:"sequence"`
	Examples []doc        `json:"examples,omitempty"`
	Contract doc          `json:"contract,omitempty"`
	Edited   string       `json:"edited,omitempty"`
	Current  architecture `json:"current"`
}

func deepDecision[T any](v T) (out T) {
	if err := json.Unmarshal(raw(v), &out); err != nil {
		panic(err)
	}
	return
}
func enrichDecision(out doc, history []decisionRevision, live, next architecture, c doc, historical bool) {
	out["beforeEdges"] = decisionEdges(live)
	_, out["coverage"] = selectionCoverage(next)
	_, out["beforeCoverage"] = selectionCoverage(live)
	if obj(c["lifecycle"])["status"] == "Released" && contractSequence(c["baselineSequence"]) != 0 {
		// Another, independent release may have landed after the baseline.
		out["beforeRelease"] = live
	}
	decisionImpact(out, live, next)
	changes, _ := out["changes"].([]doc)
	out["advisories"] = blueprintAdvisories(next, changes)
	agreedOn, comparison := reviewDate(c), time.Now().UTC().Format(time.DateOnly)
	if historical {
		comparison = agreedOn
	}
	before, after := policyConditions(live, agreedOn), policyConditions(next, comparison)
	out["beforeConditions"], out["conditions"] = before, after
	controls := conditionDelta(live, next, before, after)
	out["controls"] = controls
	out["reviews"] = reassessments(history, live, next, c, controls, out["impact"].([]doc)...)
	for _, row := range controls {
		if row["status"] == "Conflict" || row["status"] == "Unknown" {
			reason := str(row["description"])
			if detail := str(row["reason"]); detail != "" {
				reason += " " + detail
			}
			out["impact"] = append(out["impact"].([]doc), doc{"status": row["status"], "reason": reason, "subject": row["subject"], "path": row["path"], "origin": row["policy"]})
		}
	}
	if seq, _ := out["baseline"].(int); seq > 0 && seq <= len(history) {
		out["agreed"] = history[seq-1].Current
	}
}
