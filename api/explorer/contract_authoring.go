package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

// Concise agreements compile to the same state declarations as historical
// records. The input stays intact so omitted defaults survive YAML editing.
func concise(spec doc) bool {
	return spec["baseline"] != nil && obj(spec["baseline"])["source"] == nil
}

func (c Catalog) prepareAgreement(e *Entity) error {
	spec := e.Specification
	if e.Kind != "Contract" || !concise(spec) {
		return nil
	}
	base, target := obj(spec["baseline"]), obj(spec["target"])
	if len(refs(spec["specifies"])) == 0 || base == nil || target == nil {
		return fmt.Errorf("expected specifies, baseline and target")
	}
	baseID, targetID := str(base["id"]), str(target["id"])
	if !token.MatchString(baseID) || !token.MatchString(targetID) || baseID == targetID {
		return fmt.Errorf("select distinct baseline and target IDs")
	}
	b := maps.Clone(base)
	if pin, ok := base["basedOn"]; ok {
		key, state, _ := strings.Cut(str(pin), "#")
		if c[key] == nil || key == e.Key() || c[key].Kind != "Contract" || c[key].Lifecycle["status"] != "Published" || !token.MatchString(state) || len(base) > 2 {
			return fmt.Errorf("baseline needs one exact published Contract state")
		}
	} else if b["empty"] == true {
		if len(b) != 2 {
			return fmt.Errorf("empty baseline cannot contain selections")
		}
		delete(b, "empty")
		b["boundary"] = doc{"coverage": "complete"}
	} else if b["applications"] == nil && b["platforms"] == nil {
		return fmt.Errorf("inline baseline needs pinned owners or explicit empty")
	}
	if b["boundary"] == nil && b["basedOn"] == nil {
		b["boundary"] = doc{"coverage": "complete"}
	}
	if err := c.expandDeclaration(b, "baseline"); err != nil {
		return err
	}
	declarations := []any{b}
	options := obj(spec["options"])
	if spec["options"] != nil && (len(options) < 2 || obj(options[targetID]) == nil) {
		return fmt.Errorf("target.id must name one of at least two options")
	}
	ids := []string{targetID}
	for _, id := range slices.Sorted(maps.Keys(options)) {
		if id != targetID {
			ids = append(ids, id)
		}
	}
	for i, id := range ids {
		if !token.MatchString(id) || id == baseID {
			return fmt.Errorf("invalid option %q", id)
		}
		plan := copyState(target)
		if options != nil {
			patch := obj(options[id])
			if patch == nil || patch["id"] != nil {
				return fmt.Errorf("invalid option %s", id)
			}
			if err := mergeOption(plan, patch); err != nil {
				return fmt.Errorf("option %s: %w", id, err)
			}
		}
		if plan["basedOn"] != nil {
			return fmt.Errorf("every candidate starts from the agreed baseline")
		}
		plan["id"], plan["basedOn"] = id, baseID
		role := "target"
		if i > 0 {
			role = "alternative"
		}
		if err := c.expandDeclaration(plan, role); err != nil {
			return fmt.Errorf("%s: %w", id, err)
		}
		declarations = append(declarations, plan)
	}
	spec["declarations"] = declarations
	return nil
}

func mergeOption(dst, patch doc) error {
	for k, v := range patch {
		if child := obj(dst[k]); child != nil && obj(v) != nil {
			if err := mergeOption(child, obj(v)); err != nil {
				return fmt.Errorf("%s: %w", k, err)
			}
		} else {
			if _, exists := dst[k]; exists {
				return fmt.Errorf("cannot override shared target field %s", k)
			}
			dst[k] = v
		}
	}
	return nil
}

func (c Catalog) expandDeclaration(d doc, role string) error {
	for _, k := range []string{"role", "sequence", "providerStates", "providerEvidence", "representations", "realizations"} {
		if _, ok := d[k]; ok {
			return fmt.Errorf("unexpected declaration field %s", k)
		}
	}
	d["role"] = role
	for _, group := range []string{"implementations", "bindings"} {
		if d[group] == nil {
			continue
		}
		items := obj(d[group])
		if items == nil {
			return fmt.Errorf("%s must be keyed", group)
		}
		rows := []any{}
		for _, key := range slices.Sorted(maps.Keys(items)) {
			value := items[key]
			r := maps.Clone(obj(value))
			if group == "implementations" {
				if !token.MatchString(key) || r == nil || r["id"] != nil || r["responsibility"] != nil || r["role"] != nil || r["subjects"] != nil {
					return fmt.Errorf("invalid implementation %s", key)
				}
				r["id"] = key
				if subject := str(r["specifies"]); subject != "" {
					r["specifies"] = []any{doc{"target": subject}}
				}
				if role == "baseline" && r["specifies"] == nil {
					return fmt.Errorf("declare a subject or [] on %s", key)
				}
				if r["name"] == nil && r["specifies"] != nil {
					name := key
					if bp := c[str(r["blueprint"])]; bp != nil {
						name = bp.Name
					}
					r["name"] = name
				}
			} else {
				from, input, ok := strings.Cut(key, ".")
				if !ok || from == "" || !token.MatchString(input) {
					return fmt.Errorf("expected source.input binding key %s", key)
				}
				if dest := str(value); dest != "" {
					r = doc{"to": dest}
				}
				if r == nil || r["from"] != nil || r["input"] != nil || len(r) == 0 {
					return fmt.Errorf("invalid binding %s", key)
				}
				r["from"], r["input"] = from, input
			}
			rows = append(rows, r)
		}
		d[group] = rows
	}
	return nil
}
