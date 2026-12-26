package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

// Work on copies. The signed declarations must preserve author omissions.
func normalizedDeclaration(d doc, owner string) (doc, error) {
	s := maps.Clone(d)
	if pins, ok := d["requires"]; ok {
		if list(pins) == nil || d["providerStates"] != nil {
			return nil, fmt.Errorf("expected a single requires list")
		}
		s["providerStates"] = pins
	}
	if d["implementations"] == nil {
		return s, nil
	}
	if list(d["implementations"]) == nil {
		return nil, fmt.Errorf("expected implementations list")
	}
	rows := []any{}
	for _, v := range list(d["implementations"]) {
		r := maps.Clone(obj(v))
		if r == nil {
			return nil, fmt.Errorf("invalid implementation")
		}
		rows = append(rows, r)
		if _, ok := r["specifies"]; !ok {
			continue
		}
		if list(r["specifies"]) == nil || r["role"] != nil || r["subjects"] != nil || r["responsibility"] != nil {
			return nil, fmt.Errorf("use specifies entries with target and optional role on %v", r["id"])
		}
		targets := map[string]string{}
		for _, x := range list(r["specifies"]) {
			edge := obj(x)
			target := str(edge["target"])
			role := "primary"
			expected := 1
			if _, ok := edge["role"]; ok {
				role = str(edge["role"])
				expected++
			}
			if target == "" || targets[target] != "" || (role != "primary" && role != "recovery") || len(edge) != expected {
				return nil, fmt.Errorf("invalid or duplicate specifies alignment %v on %v", x, r["id"])
			}
			targets[target] = role
		}
		subjects, alignments := []any{}, []any{}
		var keys []string
		roles := map[string]bool{}
		for _, target := range slices.Sorted(maps.Keys(targets)) {
			role := targets[target]
			subjects = append(subjects, target)
			alignments = append(alignments, doc{"target": target, "role": role})
			key := target
			if role != "primary" {
				key += "@" + role
			}
			keys = append(keys, key)
			roles[role] = true
		}
		r["specifies"], r["subjects"] = alignments, subjects
		// Compatibility fields are derived only in the materialized state.
		r["role"] = ""
		if len(roles) == 1 {
			for role := range roles {
				r["role"] = role
			}
		}
		r["responsibility"] = strings.Join(keys, " + ")
		applyAlignmentIdentity(r, owner)
	}
	s["implementations"] = rows
	return s, nil
}

func applyAlignmentIdentity(r doc, owner string) {
	if len(refs(r["subjects"])) == 0 && str(r["responsibility"]) == "" {
		r["responsibility"] = "Contract/" + owner + "#" + str(r["id"])
	}
}

func alignmentRole(r doc, target string) string {
	for _, v := range list(r["specifies"]) {
		if obj(v)["target"] == target {
			return str(obj(v)["role"])
		}
	}
	if r["role"] == "recovery" {
		return "recovery"
	}
	return "primary"
}
