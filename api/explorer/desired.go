package main

import (
	"encoding/json"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
)

// The two resolved states live in the signed record. Draft editing accepts
// only the source and desired values, never caller-supplied generated states.
func authored(spec doc) doc {
	if concise(spec) {
		d := maps.Clone(spec)
		for _, k := range []string{"states", "declarations", "origins", "selections", "findings"} {
			delete(d, k)
		}
		return d
	}
	if spec["declarations"] != nil {
		d := maps.Clone(spec)
		d["states"] = d["declarations"]
		for _, field := range []string{"declarations", "origins", "selections", "findings"} {
			delete(d, field)
		}
		return d
	}
	if spec["baseline"] == nil {
		return spec
	}
	d := maps.Clone(spec)
	delete(d, "states")
	return d
}
func sameSource(old, base doc) bool { return base != nil && reflect.DeepEqual(old["baseline"], base) }
func copyState(s doc) doc {
	var v doc
	if err := json.Unmarshal(raw(s), &v); err != nil {
		panic(err)
	}
	return v
}

type sourceDeclaration struct {
	Source, Contract, State, Application string
	Sequence                             int64
	Boundary                             struct{ Components []string }
	Inline                               doc
}
type desiredImplementation struct {
	Blueprint     string
	Configuration doc
	Bindings      map[string]string
}
type desiredDeclaration struct {
	Implementations               map[string]desiredImplementation
	Workflows                     struct{ Include []string }
	Connectivity, Representations []doc
}

func (c Catalog) materializeContract(e *Entity, previous doc, pins productionPins) error {
	spec := e.Specification
	if spec["states"] != nil {
		return fmt.Errorf("resolved states are read-only")
	}
	var src sourceDeclaration
	var dst desiredDeclaration
	base := obj(spec["baseline"])
	if err := decode(base, &src); err != nil {
		return err
	}
	if err := decode(obj(spec["target"]), &dst); err != nil {
		return err
	}
	app := c[src.Application]
	if app == nil || app.Kind != "Application" || obj(spec["target"]) == nil {
		return fmt.Errorf("expected a pinned baseline application and target")
	}
	prefix := "Application/" + app.ID + "#"
	var baseline doc
	if sameSource(previous, base) && len(list(previous["states"])) > 0 {
		baseline = obj(list(previous["states"])[0])
	} else {
		var full doc
		switch src.Source {
		case "contract":
			ref := c[src.Contract]
			if ref == nil || ref.Kind != "Contract" || ref.Key() == e.Key() || ref.Lifecycle["status"] != "Published" || ref.Lifecycle["implementationStatus"] != "Accepted" || src.State == "" || src.Sequence != 0 || src.Inline != nil {
				return fmt.Errorf("baseline needs an accepted published contract and exact state")
			}
			full = contractState(ref, src.State, "")
			if full == nil || full["role"] == "alternative" {
				return fmt.Errorf("unknown or unaccepted baseline state")
			}
		case "production":
			if src.Sequence < 1 || src.Contract != "" || src.State != "" || src.Inline != nil || len(pins) == 0 {
				return fmt.Errorf("expected a pinned production sequence")
			}
			var err error
			full, err = c.productionSource(src.Application, pins)
			if err != nil {
				return err
			}
		case "inline":
			if src.Contract != "" || src.State != "" || src.Sequence != 0 || src.Inline == nil {
				return fmt.Errorf("expected inline baseline")
			}
			full = maps.Clone(src.Inline)
			full["applications"] = []any{src.Application}
		default:
			return fmt.Errorf("expected baseline source contract, production or inline")
		}
		if !slices.Equal(refs(full["applications"]), []string{src.Application}) || len(list(full["platforms"])) > 0 {
			return fmt.Errorf("expected a single matching baseline application")
		}
		var err error
		baseline, err = c.boundState(full, prefix, src.Boundary.Components)
		if err != nil {
			return err
		}
	}
	target := copyState(baseline)
	target["id"], target["name"], target["role"] = "target", "Desired architecture", "target"
	for _, w := range dst.Workflows.Include {
		target["workflows"] = append(list(target["workflows"]), w)
	}
	ids := map[string]string{}
	rows := map[string]doc{}
	for _, r := range list(target["implementations"]) {
		subjects := refs(obj(r)["subjects"])
		if len(subjects) != 1 || !strings.HasPrefix(subjects[0], prefix) {
			return fmt.Errorf("use explicit states for shared or cross-application implementations")
		}
		k := strings.TrimPrefix(subjects[0], prefix)
		if rows[k] != nil {
			return fmt.Errorf("ambiguous subject %s", k)
		}
		ids[k] = str(obj(r)["id"])
		rows[k] = obj(r)
	}
	endpoint := func(id string) string {
		if ids[id] != "" {
			return ids[id]
		}
		return prefix + id
	}
	for _, k := range slices.Sorted(maps.Keys(dst.Implementations)) {
		change := dst.Implementations[k]
		r := rows[k]
		if r == nil {
			return fmt.Errorf("unknown or out-of-scope implementation %s", k)
		}
		if change.Blueprint != "" && change.Blueprint != r["blueprint"] {
			if c[change.Blueprint] == nil || c[change.Blueprint].Kind != "Blueprint" {
				return fmt.Errorf("invalid blueprint %s", change.Blueprint)
			}
			if c[str(r["blueprint"])] == nil || c[str(r["blueprint"])].ID != c[change.Blueprint].ID {
				r["configuration"] = doc{}
				delete(r, "externalRef")
			}
			r["blueprint"] = change.Blueprint
			delete(r, "metadata")
		}
		if change.Configuration != nil {
			config := obj(r["configuration"])
			if config == nil {
				config = doc{}
			}
			for name, val := range change.Configuration {
				if val == nil {
					delete(config, name)
				} else {
					config[name] = val
				}
			}
			r["configuration"] = config
		}
		for _, input := range slices.Sorted(maps.Keys(change.Bindings)) {
			dest, output, ok := strings.Cut(change.Bindings[input], ".")
			if !ok || output == "" {
				return fmt.Errorf("expected component.output for %s", input)
			}
			bindings := slices.DeleteFunc(list(target["bindings"]), func(item any) bool { return obj(item)["from"] == ids[k] && obj(item)["input"] == input })
			target["bindings"] = append(bindings, doc{"from": ids[k], "input": input, "to": endpoint(dest), "output": output})
		}
	}
	for _, link := range dst.Connectivity {
		if link == nil {
			return fmt.Errorf("invalid connectivity")
		}
		d := maps.Clone(link)
		d["from"] = endpoint(str(link["from"]))
		d["to"] = endpoint(str(link["to"]))
		links := slices.DeleteFunc(list(target["connectivity"]), func(item any) bool { return obj(item)["from"] == d["from"] && obj(item)["to"] == d["to"] })
		target["connectivity"] = append(links, d)
	}
	for _, rep := range dst.Representations {
		if rep == nil {
			return fmt.Errorf("invalid representation")
		}
		d := maps.Clone(rep)
		d["implementation"] = endpoint(str(rep["implementation"]))
		target["representations"] = append(list(target["representations"]), d)
	}
	spec["states"] = []any{baseline, target}
	return nil
}

func (c Catalog) boundState(full doc, prefix string, components []string) (doc, error) {
	s := copyState(full)
	s["id"], s["name"], s["role"] = "baseline", "Frozen baseline", "baseline"
	delete(s, "sequence")
	delete(s, "decision")
	delete(s, "metadata")
	if len(components) == 0 {
		if s["boundary"] == nil {
			s["boundary"] = doc{"coverage": "complete"}
		}
		return s, nil
	}
	var subjects []any
	for _, id := range components {
		if !token.MatchString(id) {
			return nil, fmt.Errorf("invalid boundary component %s", id)
		}
		subjects = append(subjects, prefix+id)
	}
	s["boundary"] = doc{"coverage": "partial", "subjects": subjects}
	outside := map[string]string{}
	managed := map[string]bool{}
	s["implementations"] = slices.DeleteFunc(list(s["implementations"]), func(v any) bool {
		r := obj(v)
		id := str(r["id"])
		sub := responsibility(r)
		if slices.Contains(subjects, any(sub)) {
			managed[id] = true
			return false
		}
		outside[id] = sub
		return true
	})
	for _, group := range []string{"bindings", "connectivity", "representations", "direct"} {
		if s[group] == nil {
			continue
		}
		s[group] = slices.DeleteFunc(list(s[group]), func(item any) bool {
			d := obj(item)
			keep := false
			for _, f := range []string{"from", "to", "implementation"} {
				id := str(d[f])
				keep = keep || managed[id] || slices.Contains(subjects, any(id))
				if outside[id] != "" {
					d[f] = outside[id]
				}
			}
			return !keep
		})
	}
	// Retain workflows that have performers in the managed subset.
	if s["workflows"] == nil {
		s["workflows"] = []any{}
	}
	s["workflows"] = slices.DeleteFunc(list(s["workflows"]), func(v any) bool {
		w := c[str(v)]
		if w == nil {
			return false
		}
		return !slices.ContainsFunc(list(w.Specification["steps"]), func(row any) bool { return slices.Contains(subjects, obj(row)["performer"]) })
	})
	return s, nil
}

func (c Catalog) productionSource(app string, pins productionPins) (doc, error) {
	s := doc{"applications": []any{app}, "boundary": doc{"coverage": "complete"}}
	byPin := map[string]string{}
	workflows := map[string]bool{}
	for _, p := range pins.ordered() {
		if !slices.Contains(refs(p["applications"]), app) {
			continue
		}
		ref := c[str(p["contract"])]
		if ref == nil || p["digest"] != specDigest(ref) {
			return nil, fmt.Errorf("production pin no longer matches source")
		}
		state := contractState(ref, str(p["state"]), "")
		for _, r := range list(state["implementations"]) {
			if obj(r)["id"] != p["implementation"] {
				continue
			}
			byPin[str(p["pin"])] = str(p["implementation"])
			s["implementations"] = append(list(s["implementations"]), r)
		}
		for _, b := range list(state["bindings"]) {
			if informationBinding(obj(b)) && obj(b)["to"] == p["implementation"] {
				s["bindings"] = append(list(s["bindings"]), b)
			}
		}
		for _, rep := range list(state["representations"]) {
			if obj(rep)["implementation"] == p["implementation"] {
				s["representations"] = append(list(s["representations"]), rep)
			}
		}
		for _, w := range refs(state["workflows"]) {
			if !workflows[w] {
				s["workflows"] = append(list(s["workflows"]), w)
				workflows[w] = true
			}
		}
	}
	for _, link := range declaredProductionLinks(c, pins) {
		group := str(link["type"])
		from, to := byPin[str(link["from"])], byPin[str(link["to"])]
		if from == "" && to == "" {
			continue
		}
		if from == "" || to == "" {
			return nil, fmt.Errorf("cross-application link requires explicit states")
		}
		delete(link, "origin")
		delete(link, "type")
		delete(link, "effectiveAt")
		link["from"], link["to"] = from, to
		s[group] = append(list(s[group]), link)
	}
	return s, nil
}
