package main

import (
	"maps"
	"slices"
)

// Follow declared Information relationships, never every workload on a
// provider or every output of a Component that happens to consume this input.
func informationConditions(a architecture, date string) []doc {
	edges, _ := logicalProjection(a)
	handlers, derived := map[string][]doc{}, map[string][]doc{}
	for _, edge := range edges {
		info := str(edge["to"])
		if decisionKind(info) != "Information" || decisionKind(str(edge["from"])) != "Component" {
			continue
		}
		handlers[info] = append(handlers[info], edge)
		for _, source := range refs(obj(edge["properties"])["from"]) {
			derived[source] = append(derived[source], edge)
		}
	}

	rows := []doc{}
	seen := map[string]bool{}
	for _, edge := range edges {
		pin, root := str(edge["from"]), str(edge["to"])
		if edge["type"] != "SCOPES" || decisionKind(pin) != "Policy" || decisionKind(root) != "Information" {
			continue
		}
		rule := a.logical(pin)
		if a.editableDraft(pin) || date < str(rule["effectiveFrom"]) {
			continue
		}
		inputs := obj(rule["inputs"])
		emit := func(subject string, storage bool, path []string, status string) {
			path = append(slices.Clone(path), subject)
			for _, item := range list(inputs["requirements"]) {
				row := maps.Clone(obj(item))
				if row == nil {
					continue
				}
				row["policy"], row["origin"], row["appliesTo"] = pin, pin, "provider"
				row["subject"], row["provider"] = subject, subject
				row["path"], row["status"] = path, status
				candidates := []doc{row}
				if caps := list(inputs["capabilities"]); storage && len(caps) > 0 {
					candidates = storageConditions(a, row, caps)
				}
				for _, candidate := range candidates {
					key := string(raw(candidate))
					if !seen[key] {
						rows = append(rows, candidate)
						seen[key] = true
					}
				}
			}
		}
		var follow func(string, []string, string)
		follow = func(info string, path []string, status string) {
			if slices.Contains(path, info) {
				return
			}
			path = append(path, info)
			for _, handler := range handlers[info] {
				subject, props := str(handler["from"]), obj(handler["properties"])
				emit(subject, props["field"] == "manages", path, status)
				if via := str(props["via"]); via != "" {
					emit(via, true, append(path, subject), status)
				}
			}
			if rule["propagate"] != true {
				return
			}
			for _, output := range derived[info] {
				subject := str(output["from"])
				emit(subject, false, path, status)
				transform := str(obj(output["properties"])["transformation"])
				next := status
				if transform == "" {
					next = "Unknown"
				} else if transform == "aggregate" && slices.Contains(refs(rule["permits"]), transform) {
					// The producer remains responsible for anonymization even
					// when the downstream audience may receive an aggregate.
					terms := list(obj(a.logical(subject)["inputs"])["requirements"])
					if slices.ContainsFunc(terms, func(v any) bool { return obj(v)["id"] == "anonymize" }) {
						continue
					}
					next = "Unknown"
				}
				follow(str(output["to"]), append(path, subject), next)
			}
		}
		follow(root, []string{pin}, "Required")
	}
	return rows
}

// Only storage and delivery choices need their technical offering checked.
// An undeclared provider is unresolved. A known incompatible choice conflicts.
func storageConditions(a architecture, row doc, capabilities []any) []doc {
	subject := str(row["subject"])
	provider, bp := subject, ""
	path := slices.Clone(row["path"].([]string))
	for {
		choice := a.Implementations[provider]
		to := str(choice["provider"])
		if to == "" || slices.Contains(path, to) {
			bp = str(choice["blueprint"])
			break
		}
		path = append(path, to)
		provider = to
	}
	if bp != "" {
		path = append(path, bp)
		row["blueprint"] = bp
	}
	row["path"], row["provider"] = path, provider
	offers, err := selectionCaps(a, subject, map[string]bool{})
	results := []doc{}
	for _, value := range capabilities {
		capability := str(value)
		if obj(value) != nil {
			capability = str(obj(value)["capability"])
		}
		result := maps.Clone(row)
		result["capability"] = capability
		switch {
		case err != nil || a.logical(capability) == nil || bp == "" || row["status"] == "Unknown":
			result["status"] = "Unknown"
		case !slices.Contains(offers, capability):
			if decisionPattern(a, provider)["provides"] == nil || provider != subject && a.logical(provider)["provides"] == nil {
				result["status"] = "Unknown"
			} else {
				result["status"] = "Conflict"
			}
		}
		results = append(results, result)
	}
	return results
}
