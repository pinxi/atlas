package main

import (
	"maps"
	"slices"
	"strings"
)

// Decode the flat authoring format into the two lookups used for resolution.
// Classify direct selections first so the order of declarations is irrelevant.
// A named choice belongs to its source, never to the set of current consumers.
func bindingChanges(base architecture, rows []any) (map[string]doc, []doc, []string) {
	choices := map[string]doc{}
	var connections []doc
	var issues []string
	for _, item := range rows {
		b := obj(item)
		from, to, id := str(b["from"]), str(b["to"]), str(b["id"])
		if from == "" || to == "" || strings.ContainsAny(from+to, "| ") || (id != "" && !groupPattern.MatchString(id)) {
			issues = append(issues, "invalid binding endpoints or id on "+from)
			continue
		}
		for field := range b {
			if !slices.Contains([]string{"id", "from", "to", "configuration", "allocation", "providerContract", "requirement", "remove"}, field) {
				issues = append(issues, "unknown binding field "+field+" on "+from)
			}
		}
		if b["configuration"] != nil && obj(b["configuration"]) == nil || b["remove"] != nil && b["remove"] != true || b["id"] != nil && id == "" {
			issues = append(issues, "invalid binding properties on "+from)
			continue
		}
		// A logical subject selecting an existing provider needs no wrapper node.
		// All other links to a provider are connections from an existing selection.
		if id == "" && decisionKind(to) != "Blueprint" && b["allocation"] == nil {
			connections = append(connections, maps.Clone(b))
			continue
		}
		key := from
		if id != "" {
			root, _, _ := strings.Cut(from, "#")
			key = root + "#" + id
		}
		if _, used := choices[key]; used {
			issues = append(issues, "duplicate selection "+key)
			continue
		}
		old := base.Implementations[key]
		if id != "" && old != nil && old["from"] != from {
			issues = append(issues, "cannot change binding owner "+key)
			continue
		}
		if b["remove"] == true {
			if old == nil || old["blueprint"] != to && old["provider"] != to {
				issues = append(issues, "unknown binding to remove "+key)
				continue
			}
			choices[key] = nil
			continue
		}
		choice := maps.Clone(b)
		delete(choice, "id")
		delete(choice, "to")
		if id == "" {
			delete(choice, "from")
		}
		if decisionKind(to) == "Blueprint" {
			choice["blueprint"] = to
		} else {
			choice["provider"] = to
		}
		choices[key] = choice
	}
	var links []doc
	for _, b := range connections {
		from, to := str(b["from"]), str(b["to"])
		selection, changed := choices[from]
		if !changed {
			selection = base.Implementations[from]
		}
		// A connection without a local Blueprint can itself supply the logical
		// Component. Preserve that identity when the external provider changes.
		if b["requirement"] == nil && !changed && (selection == nil || selection["provider"] != nil) {
			if b["remove"] == true {
				if selection["provider"] != to {
					issues = append(issues, "unknown provider to remove "+from)
				}
				choices[from] = nil
			} else {
				delete(b, "from")
				delete(b, "to")
				b["provider"] = to
				choices[from] = b
			}
			continue
		}
		if b["configuration"] != nil {
			issues = append(issues, "consumer cannot configure "+to)
		}
		links = append(links, b)
	}
	return choices, links, issues
}
