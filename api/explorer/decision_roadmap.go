package main

import (
	"maps"
	"net/url"
	"slices"
	"strings"
)

// A roadmap entry is one agreement version. Assess, Build, Validate and
// Released replace its display status without duplicating the scenario.
type roadmapChoice struct {
	contract     doc
	base, before architecture
}

func decisionRoadmap(history []decisionRevision, query url.Values) doc {
	head := history[len(history)-1]
	live := head.Current
	subjects, entries := []doc{}, []doc{}
	for _, key := range slices.Sorted(maps.Keys(live.Records)) {
		if kind := decisionKind(key); kind != "Platform" && kind != "Application" {
			continue
		}
		name := str(live.Records[key]["name"])
		subjects = append(subjects, doc{"key": key, "name": name})
		for _, id := range slices.Sorted(maps.Keys(obj(live.logical(key)["components"]))) {
			child := key + "#" + id
			subjects = append(subjects, doc{"key": child, "name": name + " · " + str(live.logical(child)["name"])})
		}
	}
	choices := map[string]roadmapChoice{}
	for _, c := range history[0].Examples {
		choices[agreementID(c)] = roadmapChoice{c, live, live}
	}
	for i, r := range history {
		if i == 0 {
			continue
		}
		baseline, ok := r.Contract["baselineSequence"].(int)
		if !ok {
			baseline = int(number(r.Contract["baselineSequence"]))
		}
		if baseline < 1 || baseline > i {
			continue
		}
		base := history[baseline-1].Current
		before := live
		if obj(r.Contract["lifecycle"])["status"] == "Released" {
			before = history[i-1].Current
		}
		choices[agreementID(r.Contract)] = roadmapChoice{r.Contract, base, before}
	}
	for _, id := range slices.Sorted(maps.Keys(choices)) {
		choice := choices[id]
		next, changes, issues := proposal(choice.base, choice.before, choice.contract)
		category, path := roadmapPath(query.Get("subject"), choice.contract, changes, choice.before, next)
		if category == "" {
			continue
		}
		if changes == nil {
			changes = []doc{}
		}
		if issues == nil {
			issues = []string{}
		}
		entries = append(entries, doc{"contract": choice.contract, "category": category, "path": path, "changes": changes, "issues": issues})
	}
	out := doc{"sequence": head.Sequence, "subjects": subjects, "entries": entries}
	if ids := query["include"]; len(ids) > 0 {
		out["combined"] = combinedRoadmap(live, choices, slices.Clone(ids))
	}
	return out
}

// Prefer direct scope, then platform membership, then the shortest actual
// dependency path. Evaluate each state separately to avoid paths that never
// existed together.
func roadmapPath(subject string, c doc, changes []doc, before, after architecture) (string, []string) {
	spec := obj(c["specification"])
	scope := refs(spec["scopes"])
	if subject == "" {
		return "Direct", scope
	}
	root, _, _ := strings.Cut(subject, "#")
	for _, s := range scope {
		if s == subject || strings.HasPrefix(s, subject+"#") || s == root && decisionScope(spec, subject) {
			if s == subject {
				return "Direct", []string{s}
			}
			return "Direct", []string{subject, s}
		}
	}
	var best []string
	consider := func(path, members []string) {
		consumer := path[0]
		owner, _, _ := strings.Cut(consumer, "#")
		switch {
		case consumer == subject:
		case owner == subject:
			path = append([]string{subject}, path...)
		case slices.Contains(members, owner):
			path = append([]string{subject, owner}, path...)
		default:
			return
		}
		if len(best) == 0 || len(path) < len(best) {
			best = path
		}
	}
	for _, finding := range informationImpact(before, after, changes) {
		consider(finding["path"].([]string), refs(before.logical(subject)["includes"]))
	}
	for _, state := range []architecture{before, after} {
		members := refs(state.logical(subject)["includes"])
		for _, s := range scope {
			parent, _, _ := strings.Cut(s, "#")
			if slices.Contains(members, parent) {
				if parent == s {
					return "Member", []string{subject, s}
				}
				return "Member", []string{subject, parent, s}
			}
		}
		down := connectionPaths(true, state)
		for _, change := range changes {
			key, _, _ := strings.Cut(str(change["key"]), "|")
			if key == subject {
				return "Direct", []string{subject}
			}
			if decisionKind(key) == "Platform" && slices.Contains(refs(state.logical(key)["includes"]), root) {
				old, newMembers := refs(before.logical(key)["includes"]), refs(after.logical(key)["includes"])
				if slices.Contains(old, root) != slices.Contains(newMembers, root) {
					return "Member", []string{subject, key}
				}
			}
			paths := down.paths(key, true)
			for _, consumer := range slices.Sorted(maps.Keys(paths)) {
				if consumer == key {
					continue
				}
				consider(paths[consumer], members)
			}
		}
	}
	if best != nil {
		return "Provider", best
	}
	return "", nil
}

// Preview against independent frozen baselines. The ordinary proposal merge
// detects competing choices for one slot. The merged result has no write path.
func combinedRoadmap(live architecture, choices map[string]roadmapChoice, ids []string) doc {
	next := live
	changes, issues := []doc{}, []string{}
	groups := map[string]string{}
	slices.Sort(ids)
	for _, id := range slices.Compact(ids) {
		choice, ok := choices[id]
		if !ok {
			issues = append(issues, "unknown Contract "+id)
			continue
		}
		if obj(choice.contract["lifecycle"])["status"] == "Released" {
			issues = append(issues, id+" is already released")
			continue
		}
		if group := str(obj(choice.contract["specification"])["alternativeGroup"]); group != "" {
			if prev := groups[group]; prev != "" {
				issues = append(issues, prev+" and "+id+" are alternatives in "+group)
				continue
			}
			groups[group] = id
		}
		target, delta, findings := proposal(choice.base, next, choice.contract)
		for _, change := range delta {
			change["contract"] = id
		}
		changes = append(changes, delta...)
		// A later choice may supply a missing provider or remove a dependency.
		// Retain authorship, scope and merge errors immediately. Validate the
		// complete architecture once all selected deltas have been applied.
		interim := transitionIssues(next, target, delta)
		for _, issue := range findings {
			if !slices.Contains(interim, issue) && issue != "no architectural changes" {
				issues = append(issues, issue)
			}
		}
		next = target
	}
	issues = append(issues, transitionIssues(live, next, changes)...)
	slices.Sort(issues)
	out := doc{"changes": changes, "issues": slices.Compact(issues)}
	decisionImpact(out, live, next)
	return out
}
