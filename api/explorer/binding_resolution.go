package main

import (
	"fmt"
	"maps"
	"slices"
)

// The pair (source, input) identifies an edge. Never infer either endpoint.
// Materialize only the compatible output and properties fixed by the interface.
func resolveBinding(b, source, target doc) (doc, error) {
	input := str(b["input"])
	port := obj(obj(obj(source["interfaces"])["inputs"])[input])
	b = maps.Clone(b)
	if output, present := b["output"]; !present {
		var matches []string
		outputs := obj(target["interfaces"])["outputs"]
		for _, name := range outputNames(outputs) {
			if checkPorts(source, input, target, name) != nil {
				continue
			}
			matches = append(matches, name)
		}
		if len(matches) == 0 {
			return nil, fmt.Errorf("no compatible output")
		}
		if len(matches) > 1 {
			return nil, fmt.Errorf("ambiguous outputs %v, select an explicit output", matches)
		}
		b["output"] = matches[0]
	} else if str(output) == "" {
		return nil, fmt.Errorf("invalid explicit output")
	}
	if op := str(port["operation"]); op != "" {
		props := maps.Clone(obj(b["properties"]))
		if props == nil {
			if b["properties"] != nil {
				return nil, fmt.Errorf("invalid properties")
			}
			props = doc{}
		}
		if v, ok := props["operation"]; ok && v != op {
			return nil, fmt.Errorf("operation conflicts with %s", input)
		}
		if op == "publish" && props["consumerGroup"] != nil {
			return nil, fmt.Errorf("publisher cannot select a consumer group")
		}
		props["operation"] = op
		b["properties"] = props
	}
	return b, nil
}

// A logical obligation is scoped by the owner pin and active implementation
// role. Partial states may refer to an unimplemented boundary component.
func (c Catalog) checkObligations(apps map[string]string, alignments map[[2]string]string, s embeddedState, specs map[string]doc) error {
	for _, alias := range slices.Sorted(maps.Keys(apps)) {
		for _, item := range list(c[apps[alias]].Specification["components"]) {
			component := obj(item)
			source := alias + "#" + str(component["id"])
			for _, requirement := range list(component["requires"]) {
				req := obj(requirement)
				target := alias + "#" + str(req["target"])
				operation := str(req["operation"])
				for _, role := range []string{"primary", "recovery"} {
					from := alignments[[2]string{source, role}]
					if from == "" {
						continue
					}
					to := alignments[[2]string{target, role}]
					if to == "" && s.Boundary.Coverage == "partial" {
						to = target
					}
					matches := 0
					for _, binding := range s.Bindings {
						if binding.From != from || binding.To != to {
							continue
						}
						input := obj(obj(obj(specs[from]["interfaces"])["inputs"])[binding.Input])
						output := obj(obj(obj(specs[to]["interfaces"])["outputs"])[binding.Output])
						if !slices.Contains(refs(input["operations"]), operation) || to != target && !slices.Contains(refs(output["operations"]), operation) {
							continue
						}
						if (role == "recovery") != (binding.Properties["activation"] == "afterPromotion") {
							return fmt.Errorf("invalid activation for %s %s → %s (%s)", from, operation, to, role)
						}
						matches++
					}
					if matches != 1 {
						return fmt.Errorf("%s requires one %s binding to %s (%s), found %d", source, operation, target, role, matches)
					}
				}
			}
		}
	}
	return nil
}
