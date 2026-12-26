package main

import (
	"maps"
	"slices"
	"strings"
)

// Build both directions from the same effective bindings. A consumer whose
// access still works is exposed to a replacement, even when it has no action.
type decisionLinks map[string][]string

func (l decisionLinks) add(from, to string) {
	if from != "" && to != "" && !slices.Contains(l[from], to) {
		l[from] = append(l[from], to)
	}
}
func connectionPaths(reverse bool, a architecture) decisionLinks {
	l := decisionLinks{}
	add := func(from, to string) {
		if reverse {
			l.add(to, from)
		} else {
			l.add(from, to)
		}
	}
	for id, v := range a.Implementations {
		add(id, str(v["provider"]))
	}
	for _, b := range effectiveBindings(a) {
		add(str(b["from"]), str(b["to"]))
	}
	for _, links := range l {
		slices.Sort(links)
	}
	return l
}
func (l decisionLinks) paths(start string, reverse bool) map[string][]string {
	paths := map[string][]string{start: {start}}
	queue := []string{start}
	for len(queue) > 0 {
		at := queue[0]
		queue = queue[1:]
		for _, to := range l[at] {
			if paths[to] != nil {
				continue
			}
			path := slices.Clone(paths[at])
			if reverse {
				path = append([]string{to}, path...)
			} else {
				path = append(path, to)
			}
			paths[to] = path
			queue = append(queue, to)
		}
	}
	return paths
}
func technicalDetail(a architecture, key string) doc {
	v := a.Implementations[key]
	if v == nil {
		return nil
	}
	features, _ := selectionCaps(a, key, map[string]bool{})
	slices.Sort(features)
	return doc{"selection": v, "capabilities": slices.Compact(features), "products": decisionPattern(a, key)["includes"], "origin": a.Origins["implementations:"+key]}
}

func decisionImpact(out doc, live, next architecture) {
	impact, exposed, dependencies := []doc{}, []doc{}, []doc{}
	up, down, previous := connectionPaths(false, next), connectionPaths(true, next), connectionPaths(true, live)
	changes, _ := out["changes"].([]doc)
	failures, _ := out["issues"].([]string)
	seen := map[string]bool{}
	information := informationImpact(live, next, changes)
	for _, row := range information {
		// Information losses already have a path. Do not attribute them to
		// an unrelated binding or add a second generic agreement blocker.
		seen[str(row["reason"])] = true
	}
	for _, change := range changes {
		key := str(change["key"])
		root, _, _ := strings.Cut(key, "|")
		field := str(change["section"])
		before, after := obj(change["before"]), obj(change["after"])
		if field == "implementations" {
			before, after = technicalDetail(live, key), technicalDetail(next, key)
		}
		if field == "bindings" {
			before, after = obj(change["effectiveBefore"]), obj(change["effectiveAfter"])
		}
		reason := map[string]string{"implementations": "Implementation changed", "logical": "Logical definition changed", "bindings": "Binding changed"}[field]
		origin := next.Origins[field+":"+key]
		row := func(subject, status, msg string, path []string) doc {
			return doc{"subject": subject, "path": path, "reason": msg, "origin": origin, "status": status, "before": before, "after": after, "decision": key}
		}
		if field != "implementations" {
			impact = append(impact, row(root, "Changed", reason, []string{root}))
		}
		// Never concatenate a removed binding with a newly selected dependency.
		// Keep both complete paths so a redirection can be inspected.
		prior, proposed := previous.paths(root, true), down.paths(root, true)
		reachable := maps.Clone(prior)
		maps.Copy(reachable, proposed)
		for _, id := range slices.Sorted(maps.Keys(reachable)) {
			if field == "bindings" && id != root {
				continue
			}
			path := reachable[id]
			for _, msg := range failures {
				if seen[msg] || !(strings.HasPrefix(msg, id+" ") || strings.HasPrefix(msg, id+"|") || strings.HasPrefix(msg, id+":")) {
					continue
				}
				if slot, _, ok := strings.Cut(msg, " "); ok && strings.Contains(slot, "|") {
					target := str(effectiveBindings(next)[slot]["to"])
					if target != "" && len(path) > 1 && path[1] != target {
						continue
					}
					if target != "" && len(path) == 1 {
						path = append(slices.Clone(path), target)
					}
				}
				seen[msg] = true
				impact = append(impact, row(id, "Blocked", msg, path))
			}
			if field == "logical" {
				continue
			}
			entry := row(id, "Exposed", "Depends on the changed implementation", path)
			if id == root {
				entry = row(id, "Changed", reason, path)
			} else if proposed[id] == nil {
				entry["reason"] = "Previously depended on the changed implementation"
			}
			entry["beforePath"], entry["afterPath"] = prior[id], proposed[id]
			exposed = append(exposed, entry)
		}
		supporting := up.paths(root, false)
		for _, to := range slices.Sorted(maps.Keys(supporting)) {
			if to == root {
				continue
			}
			p := supporting[to]
			if field == "bindings" && p[1] != str(after["to"]) {
				continue
			}
			deps := row(to, "Dependency", "Supports "+root, p)
			deps["before"], deps["after"] = technicalDetail(live, to), technicalDetail(next, to)
			deps["origin"] = next.Origins["implementations:"+to]
			dependencies = append(dependencies, deps)
		}
	}
	impact = append(impact, information...)
	for _, msg := range failures {
		if !seen[msg] {
			impact = append(impact, doc{"status": "Blocked", "reason": msg, "subject": "Agreement", "path": []string{}})
		}
	}
	out["impact"], out["exposure"], out["dependencies"] = impact, exposed, dependencies
}
