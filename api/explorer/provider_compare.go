package main

import (
	"fmt"
	"maps"
	"reflect"
	"strings"
)

// Only freeze consumed exports. A new output on an unrelated provider
// component must not trigger a revision of the agreement.
func (c Catalog) freezeProviders(s doc) error {
	copy := maps.Clone(s)
	if err := c.resolveProviders(copy); err != nil {
		return err
	}
	evidence := doc{}
	for _, v := range list(s["bindings"]) {
		b := obj(v)
		alias, out := str(b["to"]), str(b["output"])
		if !strings.HasPrefix(alias, "Platform/") {
			continue
		}
		spec := obj(obj(copy["providers"])[alias])
		pin := obj(obj(spec["exports"])[out])
		if pin == nil {
			return fmt.Errorf("missing provider output %s.%s", alias, out)
		}
		if b["input"] == "placement" {
			if _, err := c.checkPlacement(s, b, pin); err != nil {
				return err
			}
		}
		evidence[alias+"."+out] = pin
	}
	s["providerEvidence"] = evidence
	return nil
}

// Check the consumer against a provider's selected interface rather than
// requiring the underlying implementation or Contract identity to stay fixed.
func (c Catalog) compareExport(s, b doc, pin string) (doc, error) {
	root, id, _ := strings.Cut(pin, "#")
	target := str(b["to"])
	platform, component, _ := strings.Cut(target, "#")
	output := str(b["output"])
	if c[root] == nil || id == "" {
		return nil, fmt.Errorf("unknown provider state %s", pin)
	}
	src := contractState(c[root], id, "")
	for _, ref := range refs(src["platforms"]) {
		if !strings.HasPrefix(ref, platform+"/") || c[ref] == nil {
			continue
		}
		for _, v := range list(c[ref].Specification["components"]) {
			if obj(v)["id"] != component {
				continue
			}
			spec, err := c.resolveExport(src, pin, target, obj(v))
			if err != nil {
				return nil, err
			}
			selection := obj(obj(spec["exports"])[output])
			if selection == nil {
				return nil, fmt.Errorf("missing output %s.%s", target, output)
			}
			for _, impl := range list(s["implementations"]) {
				if obj(impl)["id"] != b["from"] {
					continue
				}
				consumer, err := c.effective(str(obj(impl)["blueprint"]))
				if err != nil {
					return nil, err
				}
				if err := checkPorts(consumer.Specification, str(b["input"]), spec, output); err != nil {
					return selection, err
				}
				if b["input"] == "placement" {
					_, err := c.checkPlacement(s, b, selection)
					return selection, err
				}
				return selection, nil
			}
		}
	}
	return nil, fmt.Errorf("missing interface %s.%s", target, output)
}

func (c Catalog) providerComparisons(s doc, pins productionPins, proposal string) ([]doc, error) {
	rows := []doc{}
	proposed := map[string]bool{}
	if proposal != "" {
		root, id, _ := strings.Cut(proposal, "#")
		if c[root] == nil || c[root].Kind != "Contract" || id == "" || contractState(c[root], id, "") == nil {
			return nil, fmt.Errorf("unknown proposed provider state %s", proposal)
		}
		for _, ref := range refs(contractState(c[root], id, "")["platforms"]) {
			if p := c[ref]; p != nil {
				proposed["Platform/"+p.ID] = true
			}
		}
	}
	matched := false
	for _, v := range list(s["bindings"]) {
		b := obj(v)
		target := str(b["to"])
		if !strings.HasPrefix(target, "Platform/") {
			continue
		}
		platform, _, _ := strings.Cut(target, "#")
		agreed := obj(obj(s["providerEvidence"])[target+"."+str(b["output"])])
		if agreed == nil {
			copy := maps.Clone(s)
			if err := c.freezeProviders(copy); err != nil {
				return nil, err
			}
			agreed = obj(obj(copy["providerEvidence"])[target+"."+str(b["output"])])
		}
		row := doc{"from": b["from"], "input": b["input"], "to": target, "output": b["output"], "agreed": agreed, "status": "No current selection"}
		if b["input"] == "placement" {
			capacity, err := c.checkPlacement(s, b, agreed)
			if err != nil {
				return nil, err
			}
			row["requiredPlacement"] = capacity["requiredPlacement"]
			if capacity["memoryRequestGiB"] != nil {
				row["capacity"] = capacity
			}
		}
		if active := pins[target]; active != nil {
			pin := str(active["contract"]) + "#" + str(active["state"])
			current, err := c.compareExport(s, b, pin)
			row["current"] = current
			row["status"] = "Compatible"
			if err != nil {
				row["status"] = "Incompatible"
				row["issue"] = err.Error()
			} else if reflect.DeepEqual(agreed, current) {
				row["status"] = "Aligned"
			}
		}
		if proposed[platform] {
			matched = true
			next, err := c.compareExport(s, b, proposal)
			row["proposed"] = next
			row["proposedStatus"] = "Compatible"
			if err != nil {
				row["proposedStatus"] = "Incompatible"
				row["proposedIssue"] = err.Error()
			}
		}
		rows = append(rows, row)
	}
	if proposal != "" && !matched {
		return nil, fmt.Errorf("proposed state %s does not supply a selected platform", proposal)
	}
	return rows, nil
}
