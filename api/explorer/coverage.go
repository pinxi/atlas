package main

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strconv"
	"strings"
)

// Coverage represents authority, independent of what the state must display.
// Only owner-local Components and Subsystems expand transitively.
func (c Catalog) contractCoverage(specifies []string, state doc) (map[string]bool, error) {
	pins, err := c.stateSubjects(state)
	if err != nil {
		return nil, err
	}
	available := map[string][]string{}
	addPin := func(ref string) {
		if e := c[ref]; e != nil && (e.Kind == "InformationObject" || e.Kind == "Workflow") {
			available[e.Kind+"/"+e.ID] = nil
		}
	}
	for _, ref := range refs(state["workflows"]) {
		addPin(ref)
	}
	for _, v := range list(state["representations"]) {
		addPin(str(obj(v)["object"]))
	}
	for owner, pin := range pins {
		if slices.Contains(refs(state["externalReferences"]), pin) {
			continue
		}
		available[owner] = nil
		for _, v := range list(c[pin].Specification["components"]) {
			component := obj(v)
			member := owner + "#" + str(component["id"])
			available[member] = nil
			available[owner] = append(available[owner], member)
			for _, info := range list(component["information"]) {
				addPin(str(obj(info)["object"]))
			}
			for _, field := range []string{"produces", "consumes"} {
				for _, ref := range refs(component[field]) {
					addPin(ref)
				}
			}
		}
		for _, v := range list(c[pin].Specification["subsystems"]) {
			group := obj(v)
			key := owner + "#subsystem/" + str(group["id"])
			available[owner] = append(available[owner], key)
			for _, member := range refs(group["components"]) {
				available[key] = append(available[key], owner+"#"+member)
			}
		}
	}
	covered := map[string]bool{}
	for _, subject := range specifies {
		if members, ok := available[subject]; ok {
			covered[subject] = true
			for _, member := range members {
				covered[member] = true
			}
		}
	}
	return covered, nil
}

func (c Catalog) projectSubjects(e *Entity, p *projection, a agreementSpec) error {
	// Historical records still have state pins.
	if a.Specifies == nil {
		return nil
	}
	if len(a.States) == 0 {
		return fmt.Errorf("missing pinned architecture")
	}
	if len(a.Specifies) == 0 {
		return fmt.Errorf("expected at least one stable Contract subject")
	}
	covered := map[string]bool{}
	for _, state := range a.States {
		members, err := c.contractCoverage(a.Specifies, state)
		if err != nil {
			return err
		}
		maps.Copy(covered, members)
		pins, _ := c.stateSubjects(state)
		for _, subject := range a.Specifies {
			owner, local, embedded := strings.Cut(subject, "#")
			if !embedded || !members[subject] {
				continue
			}
			identity := "Identity/" + subject
			if p.nodes[identity] == nil {
				p.node(identity, "Identity", subject, subject)
			}
			from := pins[owner] + "#" + local
			if !slices.ContainsFunc(p.edges, func(edge Edge) bool {
				return edge.From == from && edge.Relationship == "REVISION_OF" && edge.To == identity
			}) {
				p.add(from, "REVISION_OF", identity, nil)
			}
		}
	}
	for i, subject := range a.Specifies {
		if !covered[subject] || slices.Contains(a.Specifies[:i], subject) {
			return fmt.Errorf("expected unique stable subject present in selected states, got %q", subject)
		}
		p.add(e.Key(), "SPECIFIES", "Identity/"+subject, doc{"subject": subject})
	}
	for _, state := range a.States[1:] {
		if err := checkChangeAuthority(e.Key(), a.States[0], state, a.Origins, covered); err != nil {
			return err
		}
	}
	return nil
}

// A retained host is valid context for a partial change. A selected child
// agreement is checked against its own subjects at projection time.
func checkChangeAuthority(contract string, before, after, origins doc, covered map[string]bool) error {
	index := func(state doc) map[string]doc {
		rows := map[string]doc{}
		for _, item := range list(state["implementations"]) {
			r := obj(item)
			rows[str(r["id"])] = r
		}
		return rows
	}
	old, next := index(before), index(after)
	// A binding can cross a partial boundary in either direction. At least one
	// end must be covered. Imported bindings retain their own authority.
	for _, group := range []string{"bindings", "connectivity"} {
		rows := func(state doc) map[string]doc {
			values := map[string]doc{}
			for _, item := range list(state[group]) {
				values[compositionKey(group, item)] = obj(item)
			}
			return values
		}
		base, plan := rows(before), rows(after)
		for _, state := range []doc{before, after} {
			owners := obj(obj(origins[str(state["id"])])[group])
			implementations := next
			if state["id"] == before["id"] {
				implementations = old
			}
			inScope := func(id string) bool {
				subjects := refs(implementations[id]["subjects"])
				return covered[id] || implementations[id] != nil && len(subjects) == 0 || slices.ContainsFunc(subjects, func(sub string) bool { return covered[sub] })
			}
			for i, item := range list(state[group]) {
				key := compositionKey(group, item)
				if reflect.DeepEqual(base[key], plan[key]) || state["id"] == before["id"] && plan[key] != nil {
					continue
				}
				if owner, _, _ := strings.Cut(str(owners[strconv.Itoa(i)]), "#"); owner != "" && owner != contract && state["id"] != before["id"] {
					continue
				}
				row := obj(item)
				if !inScope(str(row["from"])) && !inScope(str(row["to"])) {
					return fmt.Errorf("%s changes %s outside declared Contract subjects (%s)", after["id"], group, key)
				}
			}
		}
	}
	for _, state := range []doc{before, after} {
		owners := obj(obj(origins[str(state["id"])])["implementations"])
		for _, item := range list(state["implementations"]) {
			r := obj(item)
			id := str(r["id"])
			if reflect.DeepEqual(old[id], next[id]) {
				continue
			}
			origin, _, _ := strings.Cut(str(owners[id]), "#")
			if origin != "" && origin != contract && (state["id"] == before["id"] && next[id] != nil || state["id"] == after["id"]) {
				continue
			}
			for _, target := range refs(r["subjects"]) {
				if !covered[target] {
					return fmt.Errorf("%s changes %s outside declared Contract subjects (%s)", state["id"], target, id)
				}
			}
		}
	}
	return nil
}
