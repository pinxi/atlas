package main

import (
	"cmp"
	"maps"
	"reflect"
	"slices"
	"strconv"
	"strings"
)

func activeRevision(e *Entity) bool {
	return e.Lifecycle["supersededBy"] == nil && e.Lifecycle["status"] != "Archived" && (e.Lifecycle["current"] == true || e.Lifecycle["status"] == "Draft" || e.Lifecycle["status"] == "Proposed")
}

// External basedOn freezes an input and is not itself a new transition.
func roadmapPairs(e *Entity) [][2]string {
	var pairs [][2]string
	if ds := list(e.Specification["declarations"]); len(ds) > 0 {
		for _, v := range ds {
			d := obj(v)
			from := str(d["basedOn"])
			if from != "" && !strings.Contains(from, "#") {
				pairs = append(pairs, [2]string{from, str(d["id"])})
			}
		}
		return pairs
	}
	// Earlier complete-state records have ordered intermediates, then a target
	// and zero or more alternatives relative to it.
	states := slices.Clone(list(e.Specification["states"]))
	rank := map[string]int{"baseline": 0, "intermediate": 1, "target": 2, "alternative": 3}
	slices.SortStableFunc(states, func(x, y any) int {
		a, b := obj(x), obj(y)
		return cmp.Or(cmp.Compare(rank[str(a["role"])], rank[str(b["role"])]), cmp.Compare(number(a["sequence"]), number(b["sequence"])))
	})
	prev := ""
	for _, val := range states {
		d := obj(val)
		id := str(d["id"])
		if prev != "" && d["role"] != "baseline" {
			pairs = append(pairs, [2]string{prev, id})
		}
		if d["role"] != "alternative" {
			prev = id
		}
	}
	return pairs
}

// Map canonical comparison paths to the concrete implementations and authoring state.
type roadmapRow struct {
	id, title, source string
	ids               []string
}

func indexRoadmapRows(e *Entity, s doc) map[string]roadmapRow {
	origins := obj(obj(e.Specification["origins"])[str(s["id"])])
	ids := responsibilityMap(s)
	endpoint := func(v any) string { return cmp.Or(ids[str(v)], str(v)) }
	records := map[string]doc{}
	for _, v := range list(s["implementations"]) {
		records[str(obj(v)["id"])] = obj(v)
	}
	out := map[string]roadmapRow{}
	for _, collection := range []string{"implementations", "bindings", "representations", "connectivity"} {
		for index, value := range list(s[collection]) {
			row := obj(value)
			key := str(row["id"])
			x := roadmapRow{source: str(obj(origins[collection])[cmp.Or(key, strconv.Itoa(index))])}
			if collection == "connectivity" && row["origin"] == "derived" {
				for i, raw := range list(s["bindings"]) {
					binding := obj(raw)
					if binding["from"] == row["from"] && binding["to"] == row["to"] && binding["input"] == obj(row["evidence"])["input"] {
						x.source = str(obj(origins["bindings"])[strconv.Itoa(i)])
						break
					}
				}
			}
			var label string
			switch collection {
			case "implementations":
				label = responsibility(row)
				x.ids = []string{key}
				x.title = cmp.Or(str(row["name"]), key)
			case "representations":
				label = cmp.Or(key, endpoint(row["implementation"])+" "+str(row["object"])+" "+str(row["role"]))
				x.ids = []string{str(row["implementation"])}
				x.title = "Information representation"
			default:
				label = strings.TrimSpace(endpoint(row["from"]) + " → " + endpoint(row["to"]) + " " + str(row["input"]))
				x.ids = []string{str(row["from"]), str(row["to"])}
				x.title = cmp.Or(str(records[x.ids[0]]["name"]), x.ids[0]) + " → " + cmp.Or(str(records[x.ids[1]]["name"]), x.ids[1])
			}
			x.id = collection + "-" + label
			if collection == "bindings" || collection == "connectivity" {
				x.id = "interface-" + endpoint(row["from"]) + " → " + endpoint(row["to"])
			}
			r := records[x.ids[0]]
			recovery := r["role"] == "recovery" || strings.HasSuffix(str(r["responsibility"]), "-recovery")
			switch {
			case row["input"] == "replicationSource" || collection == "representations" && row["role"] == "recovery":
				x.id, x.title = "recovery-replication", "Recovery representation and replication"
			case recovery && collection == "implementations":
				x.id, x.title = "recovery-implementations", "Recovery implementations"
			case recovery && (collection == "bindings" || collection == "connectivity" && obj(row["evidence"]) != nil):
				x.id, x.title = "recovery-bindings", "Recovery database binding"
			}
			k := collection + "[" + label + "]"
			path := k
			for i := 2; out[path].id != ""; i++ {
				path = k + " " + strconv.Itoa(i)
			}
			out[path] = x
		}
	}
	for i, v := range list(s["direct"]) {
		label := compositionKey("direct", v)
		out["direct["+label+"]"] = roadmapRow{id: "direct-" + label, title: label, source: str(obj(origins["direct"])[strconv.Itoa(i)])}
	}
	for _, group := range []string{"workflows", "platforms", "applications", "externalReferences", "requires"} {
		for i, pin := range refs(s[group]) {
			id := compositionKey("workflows", pin)
			out[group+"["+id+"]"] = roadmapRow{id: group + "-" + id, title: pin, source: str(obj(origins[group])[strconv.Itoa(i)])}
		}
	}
	return out
}

func transitionName(e *Entity, a, b doc) string {
	for _, v := range list(e.Specification["comparisons"]) {
		d := obj(v)
		if d["from"] == a["id"] && d["to"] == b["id"] && str(d["name"]) != "" {
			return str(d["name"])
		}
	}
	if title := str(obj(e.Metadata["scenarioTitles"])[str(b["id"])]); title != "" {
		return title
	}
	if name := str(b["name"]); name != "" && !strings.HasSuffix(name, " · "+strings.ToUpper(str(b["id"]))) && name != "Target" {
		return name
	}
	return e.Name
}

func (c Catalog) scenario(e *Entity, from, to string) doc {
	if e == nil || e.Kind != "Contract" || from == to {
		return nil
	}
	view, err := c.effective(e.Key())
	if err != nil {
		return nil
	}
	return c.resolvedScenario(e, view.Specification, from, to)
}

func (c Catalog) resolvedScenario(e *Entity, spec doc, from, to string) doc {
	resolved := &Entity{Specification: spec}
	a, b := contractState(resolved, from, ""), contractState(resolved, to, "")
	if a == nil || b == nil {
		return nil
	}
	ref := e.ID + "/" + e.Version
	title := transitionName(e, a, b)
	selections := obj(e.Specification["selections"])
	left, right := obj(selections[from]), obj(selections[to])
	rows := indexRoadmapRows(resolved, a)
	maps.Copy(rows, indexRoadmapRows(resolved, b))
	groups := map[string]doc{}
	ids := responsibilityMap(a)
	maps.Copy(ids, responsibilityMap(b))
	var changes []doc
	byPath := map[string]doc{}
	for _, diff := range stateComparison(e, a, b)["changes"].([]doc) {
		path := str(diff["field"])
		// A newly added interface or representation may omit its empty options.
		// Compare those rows consistently across concise and full declarations.
		if strings.HasSuffix(path, "]") {
			for _, side := range []string{"before", "after"} {
				for _, key := range []string{"properties", "configuration"} {
					row := obj(diff[side])
					if options := obj(row[key]); options != nil && len(options) == 0 {
						delete(row, key)
					}
				}
			}
		}
		if strings.Contains(path, "].metadata.") || strings.HasSuffix(path, "].metadata") {
			continue
		}
		prefix, _, _ := strings.Cut(path, "].")
		x := rows[strings.TrimSuffix(prefix, "]")+"]"]
		if strings.HasPrefix(path, "representations[") {
			for _, row := range list(b["representations"]) {
				r := obj(row)
				if r["id"] != nil && x.id == "representations-"+str(r["id"]) {
					if info := c[str(r["object"])]; info != nil {
						x.title = info.Name + " · " + str(r["role"])
					}
				}
			}
		}
		if x.id == "" {
			x = roadmapRow{id: "scope-" + path, title: "Architecture scope"}
		}
		if pin := cmp.Or(str(diff["after"]), str(diff["before"])); c[pin] != nil && len(x.ids) == 0 {
			x.title = c[pin].Name + " · " + c[pin].Kind
		}
		if strings.HasSuffix(path, ".blueprint") {
			x.title += " modernization"
		}
		origin, owner, start, end := "local", ref, from, to
		sourceContract, baselineRef := ref, ref
		for _, k := range slices.Sorted(maps.Keys(right)) {
			if right[k] == left[k] || x.source == "" {
				continue
			}
			oldKey, oldState, _ := strings.Cut(str(left[k]), "#")
			newKey, newState, _ := strings.Cut(str(right[k]), "#")
			// An included state can inherit a declaration from an earlier
			// state in the same pinned revision.
			sourceKey, _, _ := strings.Cut(x.source, "#")
			if sourceKey != oldKey && sourceKey != newKey {
				continue
			}
			if oldState != "" && c[newKey] != nil && c[oldKey] != nil {
				parent := c[newKey]
				owner, origin, start, end = strings.TrimPrefix(newKey, "Contract/"), "incorporated", oldState, newState
				sourceContract = strings.TrimPrefix(oldKey, "Contract/")
				baselineRef = sourceContract
				// A new revision may carry forward the exact baseline. Only then
				// can we navigate directly to its own before/after comparison.
				if oldKey != newKey && reflect.DeepEqual(comparableState(contractState(c[oldKey], start, "")), comparableState(contractState(parent, start, ""))) {
					sourceContract = owner
				}
				x.id = "incorporated-" + k
				x.title = transitionName(parent, contractState(c[oldKey], start, ""), contractState(parent, end, ""))
			}
		}
		if groups[x.id] == nil {
			groups[x.id] = doc{"id": x.id, "title": x.title, "origin": origin, "contract": owner, "fromContract": sourceContract, "baselineContract": baselineRef, "from": start, "to": end, "fields": []string{}, "implementations": []string{}, "responsibilities": []string{}}
			changes = append(changes, groups[x.id])
		}
		g := groups[x.id]
		g["fields"] = append(g["fields"].([]string), path)
		for _, local := range x.ids {
			if !slices.Contains(g["implementations"].([]string), local) {
				g["implementations"] = append(g["implementations"].([]string), local)
				g["responsibilities"] = append(g["responsibilities"].([]string), cmp.Or(ids[local], local))
			}
		}
		byPath[path] = diff
	}
	if len(changes) == 0 {
		return nil
	}
	group := "Application"
	if len(list(b["platforms"])) > 0 {
		group = "Platform"
	}
	if len(changes) == 1 {
		id := str(changes[0]["id"])
		switch {
		case strings.HasPrefix(id, "representations-"):
			group = "Topic"
		case strings.HasPrefix(id, "interface-"):
			group = "Integration"
		}
		if strings.HasPrefix(id, "implementations-") {
			for _, v := range list(b["implementations"]) {
				r := obj(v)
				if obj(r["configuration"])["topic"] != nil && id == "implementations-"+responsibility(r) {
					group = "Topic"
				}
				if r["externalRef"] != nil && id == "implementations-"+responsibility(r) {
					group = "Shared infrastructure"
				}
			}
		}
		if title == e.Name && group == "Application" && str(obj(e.Metadata["scenarioTitles"])[to]) == "" {
			title = str(changes[0]["title"])
		}
		if changes[0]["origin"] == "local" {
			changes[0]["title"] = title
		}
	}
	return doc{"status": e.Lifecycle["status"], "role": b["role"], "id": e.ID + ":" + e.Version + ":" + from + ":" + to, "title": title, "contract": ref, "from": from, "to": to, "group": group, "changes": changes, "overlaps": []doc{}, "revisions": []string{ref}, "differences": byPath}
}

func overlapKind(a, b doc) string {
	for _, d := range a["changes"].([]doc) {
		if d["origin"] == "incorporated" && d["fromContract"] == d["contract"] && slices.Contains(b["revisions"].([]string), str(d["contract"])) && d["from"] == b["from"] && d["to"] == b["to"] {
			return "incorporates"
		}
	}
	x, y := a["differences"].(map[string]doc), b["differences"].(map[string]doc)
	if reflect.DeepEqual(x, y) && sameResponsibilities(a, b) {
		return "equivalent"
	}
	for k, d := range x {
		if other := y[k]; other != nil && reflect.DeepEqual(d["before"], other["before"]) && !reflect.DeepEqual(d["after"], other["after"]) {
			return "conflicting"
		}
	}
	for k := range x {
		prefix, _, _ := strings.Cut(k, "]")
		for key := range y {
			if strings.HasPrefix(key, prefix+"]") {
				return "related"
			}
		}
	}
	for _, m := range a["changes"].([]doc) {
		for _, n := range b["changes"].([]doc) {
			for _, key := range m["responsibilities"].([]string) {
				if slices.Contains(n["responsibilities"].([]string), key) {
					return "related"
				}
			}
		}
	}
	return ""
}

func (c Catalog) roadmap(platform *Entity) []doc {
	out := []doc{}
	if platform == nil || platform.Kind != "Platform" {
		return out
	}
	// A roadmap spans the platform's revisions. State resolution still uses
	// the exact revision pinned by each state, including the P1 → P2 upgrade.
	members := refs(platform.Specification["includes"])
	inPlatform := func(pin string) bool {
		return strings.HasPrefix(pin, "Platform/"+platform.ID+"/")
	}
	member := func(pin string) bool {
		app := c[pin]
		return app != nil && slices.ContainsFunc(members, func(m string) bool {
			return strings.HasPrefix(m, "Application/"+app.ID+"/")
		})
	}
	contracts := []*Entity{}
	for _, e := range c {
		if e.Kind == "Contract" && activeRevision(e) {
			contracts = append(contracts, e)
		}
	}
	slices.SortFunc(contracts, func(a, b *Entity) int {
		if (a.Lifecycle["current"] == true) != (b.Lifecycle["current"] == true) {
			if a.Lifecycle["current"] == true {
				return -1
			}
			return 1
		}
		return strings.Compare(a.Key(), b.Key())
	})
	for _, e := range contracts {
		var effective doc
		for _, pair := range roadmapPairs(e) {
			to := contractState(e, pair[1], "")
			if !slices.ContainsFunc(refs(to["platforms"]), inPlatform) && (len(list(to["platforms"])) > 0 || !slices.ContainsFunc(refs(to["applications"]), member)) {
				continue
			}
			if effective == nil {
				view, err := c.effective(e.Key())
				if err != nil {
					break
				}
				effective = view.Specification
			}
			s := c.resolvedScenario(e, effective, pair[0], pair[1])
			if s == nil {
				continue
			}
			if i := slices.IndexFunc(out, func(row doc) bool {
				return strings.HasPrefix(str(row["contract"]), e.ID+"/") && row["from"] == s["from"] && row["to"] == s["to"] && reflect.DeepEqual(row["differences"], s["differences"]) && sameResponsibilities(row, s)
			}); i >= 0 {
				out[i]["revisions"] = append(out[i]["revisions"].([]string), str(s["contract"]))
			} else {
				out = append(out, s)
			}
		}
	}
	for i, a := range out {
		for _, b := range out[i+1:] {
			kind := overlapKind(a, b)
			inverse := kind
			if kind == "incorporates" {
				inverse = "incorporated"
			} else if overlapKind(b, a) == "incorporates" {
				kind, inverse = "incorporated", "incorporates"
			}
			if kind == "" {
				continue
			}
			link := func(s, t doc, k string) {
				s["overlaps"] = append(s["overlaps"].([]doc), doc{"classification": k, "title": t["title"], "contract": t["contract"], "from": t["from"], "to": t["to"]})
			}
			link(a, b, kind)
			link(b, a, inverse)
		}
	}
	return out
}

func sameResponsibilities(a, b doc) bool {
	keys := func(s doc) map[string]bool {
		res := map[string]bool{}
		for _, g := range s["changes"].([]doc) {
			for _, id := range g["responsibilities"].([]string) {
				res[id] = true
			}
		}
		return res
	}
	return maps.Equal(keys(a), keys(b))
}
