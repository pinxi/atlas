package main

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
	"time"
)

// Resolve requirements in one architecture, at one date. Publication alone
// never moves a pin. Independently effective rules must explicitly scope it.
func policyConditions(a architecture, date string) []doc {
	rows := []doc{}
	links := effectiveBindings(a)
	downstream := connectionPaths(true, a)
	var expand func(doc, any)
	expand = func(ctx doc, value any) {
		rule := obj(value)
		ref := str(value)
		if rule != nil {
			ref = str(rule["policy"])
		}
		if ref != "" {
			path := ctx["path"].([]string)
			if slices.Contains(path, ref) {
				return
			} // validation reports cycles
			policy := a.logical(ref)
			scope := maps.Clone(ctx)
			scope["path"] = append(slices.Clone(path), ref)
			scope["policy"] = ref
			if rule["propagate"] == true || policy["propagate"] == true {
				scope["propagate"] = true
			}
			for _, part := range refs(policy["includes"]) {
				expand(scope, part)
			}
			for _, item := range list(obj(policy["inputs"])["requirements"]) {
				expand(scope, item)
			}
			return
		}
		if rule == nil {
			return
		}
		row := maps.Clone(ctx)
		for _, field := range []string{"id", "description", "criteria", "approvals", "evidence", "maximumHours", "propagate", "capability", "information"} {
			if v, ok := rule[field]; ok {
				row[field] = v
			}
		}
		subject := str(row["subject"])
		if limit := number(row["maximumHours"]); limit > 0 {
			selected := obj(a.Implementations[subject]["configuration"])["secretLifetimeHours"]
			if selected == nil {
				row["status"] = "Unknown"
				row["reason"] = "No credential lifetime is declared for this selection."
			} else if number(selected) > limit {
				row["status"] = "Conflict"
				row["reason"] = fmt.Sprintf("The selected lifetime is %g hours. The limit is %g hours.", number(selected), limit)
			}
		}
		rows = append(rows, row)
		if row["propagate"] == true {
			consumers := downstream.paths(subject, true)
			for _, id := range slices.Sorted(maps.Keys(consumers)) {
				if id == subject {
					continue
				}
				propagated := maps.Clone(row)
				propagated["subject"] = id
				propagated["path"] = append(slices.Clone(consumers[id]), row["path"].([]string)[1:]...)
				rows = append(rows, propagated)
			}
		}
	}
	apply := func(subject, provider, origin, side string, terms []any, path []string, features []string) {
		for _, v := range terms {
			r := obj(v)
			status := "Required"
			if feature := str(r["capability"]); feature != "" && !slices.Contains(features, feature) {
				// Optional features of an implementation only apply when the
				// client actually needs them. An unqualified API dependency
				// can leave the logical offering ambiguous.
				if len(features) != 0 || side == "inputs" || decisionKind(origin) == "Blueprint" {
					continue
				}
				// A connection without a declared offering cannot establish applicability.
				status = "Unknown"
			}
			if info := str(r["information"]); info != "" && !slices.ContainsFunc(list(a.logical(subject)["consumes"]), func(x any) bool { return x == info || obj(x)["information"] == info }) {
				continue
			}
			ctx := doc{"subject": subject, "provider": provider, "origin": origin, "path": path, "status": status, "appliesTo": map[string]string{"inputs": "provider", "outputs": "consumer"}[side]}
			if decisionKind(origin) == "Blueprint" {
				ctx["blueprint"] = origin
			}
			if feature := str(r["capability"]); feature != "" {
				ctx["capability"] = feature
			}
			expand(ctx, v)
		}
	}
	// Contract pins follow the explicitly scoped subject. Inline acceptance
	// criteria stay on the agreement and are reassessed against their paths.
	type termSource struct {
		origin string
		term   any
	}
	outputs := map[string][]termSource{}
	for _, key := range slices.Sorted(maps.Keys(a.Records)) {
		if decisionKind(key) != "Contract" {
			continue
		}
		spec := a.logical(key)
		for _, side := range []string{"inputs", "outputs"} {
			for _, term := range list(obj(spec[side])["requirements"]) {
				if str(term) == "" && str(obj(term)["policy"]) == "" {
					continue
				}
				scopes := refs(obj(term)["appliesTo"])
				if len(scopes) == 0 {
					scopes = refs(spec["scopes"])
				}
				for _, subject := range scopes {
					if !decisionScope(spec, subject) || a.logical(subject) == nil {
						continue
					}
					if side == "outputs" {
						outputs[subject] = append(outputs[subject], termSource{key, term})
						continue
					}
					caps, _ := selectionCaps(a, subject, map[string]bool{})
					apply(subject, subject, key, side, []any{term}, []string{subject, key}, caps)
				}
			}
		}
	}

	// Input obligations belong to the selecting subject, including internal parts.
	var inputs func(string, string, []string)
	inputs = func(subject, key string, path []string) {
		if slices.Contains(path, key) {
			return
		}
		path = append(slices.Clone(path), key)
		spec := a.logical(key)
		caps, _ := selectionCaps(a, subject, map[string]bool{})
		apply(subject, subject, key, "inputs", list(obj(spec["inputs"])["requirements"]), path, caps)
		if parent := str(spec["specializes"]); parent != "" {
			inputs(subject, parent, path)
		}
		for _, part := range refs(spec["includes"]) {
			if kind := decisionKind(part); kind == "Product" || kind == "Blueprint" {
				inputs(subject, part, path)
			}
		}
	}
	for _, subject := range slices.Sorted(maps.Keys(a.Implementations)) {
		choice := a.Implementations[subject]
		inputs(subject, subject, nil)
		if bp := str(choice["blueprint"]); bp != "" {
			inputs(subject, bp, []string{subject})
			// A Blueprint fulfilling an explicit input also makes the
			// selector a consumer of that particular offering.
			caps, _ := selectionCaps(a, subject, map[string]bool{})
			var direct []string
			for _, need := range capabilityIDs(obj(a.logical(subject)["inputs"])["capabilities"], false) {
				if slices.Contains(caps, need) {
					direct = append(direct, need)
				}
			}
			if len(direct) != 0 {
				spec, _ := blueprintSpec(a, bp)
				apply(subject, subject, bp, "outputs", list(obj(spec["outputs"])["requirements"]), []string{subject, bp}, direct)
			}
		}
	}
	for _, key := range slices.Sorted(maps.Keys(a.Records)) {
		spec := a.logical(key)
		switch decisionKind(key) {
		case "Application", "Platform":
			inputs(key, key, nil)
		case "Policy":
			if effective := str(spec["effectiveFrom"]); effective == "" || date < effective || a.editableDraft(key) {
				continue
			}
			for _, scope := range refs(spec["scopes"]) {
				for _, subject := range slices.Sorted(maps.Keys(a.Implementations)) {
					bp := str(a.Implementations[subject]["blueprint"])
					if scope != subject && scope != bp && !strings.HasPrefix(subject, scope+"#") {
						continue
					}
					path := []string{subject}
					if bp == scope {
						path = append(path, bp)
					}
					expand(doc{"subject": subject, "provider": subject, "origin": key, "appliesTo": "provider", "status": "Required", "path": path}, key)
				}
			}
		}
	}
	// Trace a client's own connection through the logical provider. Do not
	// treat co-tenants or every feature of a cluster as consumer requirements.
	for _, slot := range slices.Sorted(maps.Keys(links)) {
		b := links[slot]
		client, target := str(b["from"]), str(b["to"])
		features := refs(b["capabilities"])
		path := []string{client}
		for target != "" && !slices.Contains(path, target) {
			path = append(slices.Clone(path), target)
			apply(client, target, target, "outputs", list(obj(a.logical(target)["outputs"])["requirements"]), path, features)
			for _, src := range outputs[target] {
				apply(client, target, src.origin, "outputs", []any{src.term}, append(slices.Clone(path), src.origin), features)
			}
			choice := a.Implementations[target]
			if bp := str(choice["blueprint"]); bp != "" {
				spec, _ := blueprintSpec(a, bp)
				apply(client, target, bp, "outputs", list(obj(spec["outputs"])["requirements"]), append(slices.Clone(path), bp), features)
			}
			target = str(choice["provider"])
		}
	}
	rows = append(rows, informationConditions(a, date)...)
	return rows
}

func reviewDate(c doc) string {
	if frozen := str(c["comparisonDate"]); frozen != "" {
		return frozen
	}
	return time.Now().UTC().Format(time.DateOnly)
}

// A condition keeps its identity across pin changes. Match identical paths
// first and never guess when several origins supply the same local ID.
func conditionDelta(live, next architecture, before, after []doc) []doc {
	type identity struct{ subject, provider, side, id string }
	key := func(r doc) identity {
		return identity{str(r["subject"]), str(r["provider"]), str(r["appliesTo"]), str(r["id"])}
	}
	previous := map[string]doc{}
	for _, row := range before {
		previous[string(raw(row))] = row
	}
	var additions []doc
	rows := []doc{}
	for _, row := range after {
		exact := string(raw(row))
		if previous[exact] == nil {
			additions = append(additions, row)
			continue
		}
		delete(previous, exact)
		if slices.ContainsFunc(row["path"].([]string), func(ref string) bool {
			if row["appliesTo"] == "consumer" && ref == row["subject"] {
				return false
			}
			return !reflect.DeepEqual(live.Implementations[ref], next.Implementations[ref])
		}) {
			rows = append(rows, row)
		}
	}
	origins := map[identity][]string{}
	for rawKey, row := range previous {
		origins[key(row)] = append(origins[key(row)], rawKey)
	}
	counts := map[identity]int{}
	for _, row := range additions {
		counts[key(row)]++
	}
	for _, row := range additions {
		id := key(row)
		if matches := origins[id]; id.id != "" && len(matches) == 1 && counts[id] == 1 {
			row = maps.Clone(row)
			row["before"] = previous[matches[0]]
			delete(previous, matches[0])
		}
		rows = append(rows, row)
	}
	for _, k := range slices.Sorted(maps.Keys(previous)) {
		row := maps.Clone(previous[k])
		row["status"] = "Removed"
		delete(row, "reason")
		rows = append(rows, row)
	}
	return rows
}
