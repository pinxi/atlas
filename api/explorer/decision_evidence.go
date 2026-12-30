package main

import (
	"maps"
	"net/url"
	"slices"
	"strings"
)

// Only implementation choices and their Blueprint composition establish
// product use. A call to another app does not select its infrastructure.
func selectionEvidence(a architecture, subject string) doc {
	links := decisionLinks{}
	edges := map[[2]string]doc{}
	connections, paths := []doc{}, []doc{}
	sources := map[string]string{}
	gaps := []string{}
	cite := func(key string) {
		if key == "" {
			return
		}
		if decisionKind(key) == "Contract" {
			sources[key] = "#entities/Contracts/" + strings.TrimPrefix(key, "Contract/") + "/Architecture"
		} else {
			q := url.QueryEscape(key)
			sources[key] = "#data/graph?key=" + q + "&select=" + q
		}
	}
	citeEdge := func(e doc) {
		cite(str(e["from"]))
		cite(str(e["to"]))
		cite(str(obj(e["properties"])["origin"]))
	}
	cite(subject)
	matches := func(key string) bool { return key == subject || strings.HasPrefix(key, subject+"#") }
	for _, edge := range decisionEdges(a) {
		from, to := str(edge["from"]), str(edge["to"])
		switch edge["type"] {
		case "DEFINES":
			if matches(to) && a.Implementations[to] == nil {
				gaps = append(gaps, "No implementation recorded for "+to)
				citeEdge(edge)
			}
			continue
		case "BINDS_TO":
			if obj(edge["properties"])["field"] == "bindings" {
				if matches(from) || matches(to) {
					connections = append(connections, edge)
					citeEdge(edge)
				}
				continue
			}
		case "INCLUDES", "SPECIALIZES":
			if decisionKind(from) != "Blueprint" {
				continue
			}
		default:
			continue
		}
		links.add(from, to)
		edges[[2]string{from, to}] = edge
	}
	for _, next := range links {
		slices.Sort(next)
	}
	// Resolve through the requested subject before choosing shortest paths.
	// Two branches may include the same Product via different Blueprints.
	downstream := links.paths(subject, false)
	for _, start := range slices.Sorted(maps.Keys(a.Implementations)) {
		reached := links.paths(start, false)
		var prefix []string
		if !matches(start) {
			if reached[subject] == nil {
				continue
			}
			prefix = reached[subject][:len(reached[subject])-1]
			reached = downstream
		}
		found := false
		for _, product := range slices.Sorted(maps.Keys(reached)) {
			if decisionKind(product) != "Product" {
				continue
			}
			if a.Records[product] == nil || a.logical(start) == nil && a.Implementations[start]["from"] == nil {
				continue
			}
			path := slices.Concat(prefix, reached[product])
			steps := []doc{}
			for i, to := range path[1:] {
				e := edges[[2]string{path[i], to}]
				citeEdge(e)
				steps = append(steps, e)
			}
			owner, _, _ := strings.Cut(start, "#")
			cite(owner)
			paths = append(paths, doc{"owner": owner, "subject": start, "product": product, "steps": steps})
			found = true
		}
		if !found {
			gaps = append(gaps, "No resolved Product for "+start)
		}
	}
	if len(paths) == 0 {
		gaps = append(gaps, "No selected Product path recorded for "+subject+". Other dependencies may exist.")
	}
	_, coverage := selectionCoverage(a)
	for _, c := range coverage {
		if _, ok := sources[str(c["subject"])]; ok && c["status"] != "Supported" {
			gaps = append(gaps, str(c["subject"])+": "+str(c["capability"])+" "+str(c["status"]))
		}
	}
	slices.Sort(gaps)
	return doc{"paths": paths, "connections": connections, "sources": sources, "gaps": slices.Compact(gaps)}
}

// A released agreement describes the frozen selection at release. Evaluate
// proposals against today's selection using the same baseline as Roadmap.
func decisionEvidence(history []decisionRevision, subject, contract string) (doc, string) {
	head := history[len(history)-1]
	live := head.Current
	switch decisionKind(subject) {
	case "Platform", "Application", "Component", "Product", "Blueprint":
	default:
		return nil, "Expected an exact catalog subject"
	}
	result := doc{"sequence": head.Sequence, "subject": subject, "current": selectionEvidence(live, subject),
		"coverage": "One shortest path through the subject per selection and Product. Direct service connections are separate."}
	if contract != "" {
		var intent doc
		for _, c := range history[0].Examples {
			if agreementID(c) == contract {
				intent = c
			}
		}
		var saved decisionRevision
		for _, rev := range history {
			if rev.Contract != nil && agreementID(rev.Contract) == contract {
				saved = rev
				intent = rev.Contract
			}
		}
		if intent == nil {
			return nil, "Unknown Contract revision"
		}
		status := str(obj(intent["lifecycle"])["status"])
		baseline := contractSequence(intent["baselineSequence"])
		selected := saved.Current
		issues := []string{}
		if status != "Released" {
			if saved.Sequence == 0 {
				baseline = head.Sequence
			}
			if baseline < 1 || baseline > len(history) {
				return nil, "Unknown baseline"
			}
			selected, _, issues = proposal(history[baseline-1].Current, live, intent)
		}
		comparison := selectionEvidence(selected, subject)
		comparison["contract"] = contract
		comparison["href"] = "#entities/Contracts/" + strings.TrimPrefix(contract, "Contract/") + "/Architecture"
		comparison["status"] = status
		comparison["baseline"] = baseline
		if saved.Sequence > 0 {
			comparison["sequence"] = saved.Sequence
		}
		if len(issues) > 0 {
			comparison["issues"] = issues
		}
		result["comparison"] = comparison
		if selected.Records[subject] != nil || selected.logical(subject) != nil || selected.Implementations[subject] != nil {
			return result, ""
		}
	}
	if live.Records[subject] == nil && live.logical(subject) == nil && live.Implementations[subject] == nil {
		return nil, "Unknown subject at this catalog sequence"
	}
	return result, ""
}
