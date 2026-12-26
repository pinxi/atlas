package main

import (
	"slices"
	"strings"
)

type informationInput struct{ consumer, info, via string }

type informationGraph struct {
	inputs  map[informationInput]bool
	outputs map[string][]doc
}

type publication struct {
	publishers []string
	private    bool
	uncertain  bool
}

// Only declared publications supply a consumer. Stewardship and owner
// summaries are also PROVIDES edges, but neither publishes an exchange.
func publications(a architecture) informationGraph {
	edges, _ := logicalProjection(a)
	g := informationGraph{map[informationInput]bool{}, map[string][]doc{}}
	for _, edge := range edges {
		from, info := str(edge["from"]), str(edge["to"])
		props := obj(edge["properties"])
		switch props["field"] {
		case "produces":
			g.outputs[info] = append(g.outputs[info], edge)
		case "consumes":
			g.inputs[informationInput{from, info, str(props["via"])}] = true
		}
	}
	return g
}

func (g informationGraph) supply(input informationInput) publication {
	supply := publication{publishers: []string{}}
	owner, _, _ := strings.Cut(input.consumer, "#")
	for _, edge := range g.outputs[input.info] {
		id, props := str(edge["from"]), obj(edge["properties"])
		producer, _, _ := strings.Cut(id, "#")
		if producer != owner && props["visibility"] != "enterprise" && props["visibility"] != "external" {
			supply.private = true
			continue
		}
		// A consumer may require a specific channel. An unspecified
		// delivery path cannot confirm that a replacement reaches it.
		if input.via != "" && input.via != str(props["via"]) {
			supply.uncertain = supply.uncertain || props["via"] == nil
			continue
		}
		if !slices.Contains(supply.publishers, id) {
			supply.publishers = append(supply.publishers, id)
		}
	}
	return supply
}

// Compare complete states. Removing an input in the same agreement ends
// that dependency. Adding a publisher alone does not move any consumer.
func informationImpact(live, next architecture, changes []doc) []doc {
	if !slices.ContainsFunc(changes, func(d doc) bool { return d["section"] == "logical" }) {
		return nil
	}
	before, after := publications(live), publications(next)
	var rows []doc
	for input := range after.inputs {
		previous, proposed := before.supply(input), after.supply(input)
		// New consumers must also be checked against the final proposal.
		// They have no previous delivery path, even if the output existed.
		added := !before.inputs[input]
		path := []string{input.consumer, input.info}
		row := doc{"subject": input.consumer, "information": input.info, "after": doc{"publishers": proposed.publishers}}
		if added {
			if len(proposed.publishers) > 0 {
				continue
			}
			row["decision"] = input.consumer
		} else {
			var lost []string
			for _, id := range previous.publishers {
				if !slices.Contains(proposed.publishers, id) {
					lost = append(lost, id)
				}
			}
			if len(lost) == 0 {
				continue
			}
			if len(lost) == 1 {
				row["decision"] = lost[0]
				path = append(path, lost[0])
			}
			row["beforePath"] = path
			row["before"] = doc{"publishers": previous.publishers}
		}
		row["path"] = path
		if key := str(row["decision"]); key != "" {
			row["origin"] = next.Origins["logical:"+key]
		}
		if input.via != "" {
			row["via"] = input.via
		}
		switch {
		case len(proposed.publishers) > 0:
			row["status"] = "Reassess"
			row["reason"] = "Check delivery of " + input.info + " after the publisher change."
			if len(proposed.publishers) == 1 {
				row["afterPath"] = []string{input.consumer, input.info, proposed.publishers[0]}
			}
		case proposed.uncertain:
			row["status"] = "Unknown"
			row["reason"] = "Confirm delivery of " + input.info + " through " + input.via
		case added && len(previous.publishers) == 0 && len(after.outputs[input.info]) == 0:
			row["status"] = "Unknown"
			row["reason"] = "No publisher is documented for " + input.info
		default:
			row["status"] = "Blocked"
			reason := input.consumer + " requires " + input.info
			if proposed.private {
				reason += ", which is private to its publisher"
			} else {
				reason += ", which has no available publisher"
			}
			if input.via != "" {
				reason += " via " + input.via
			}
			row["reason"] = reason
		}
		rows = append(rows, row)
	}
	slices.SortFunc(rows, func(a, b doc) int {
		for _, field := range []string{"subject", "information", "via"} {
			if order := strings.Compare(str(a[field]), str(b[field])); order != 0 {
				return order
			}
		}
		return 0
	})
	return rows
}
