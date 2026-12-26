package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"
)

// Strict specifications. Only configuration, interfaces and descriptive
// architecture fields are open maps. Relation names never come from user input.
type technical struct {
	Abstract                                                 *bool
	Architecture, Configuration, Constraints, Implementation doc
	Interfaces                                               struct {
		Inputs  doc
		Outputs any
	}
	Includes []struct {
		ID, Product, Blueprint, Role string
		Resources                    []doc
		Implementation               doc
	}
	Specializes string
	Implements  []struct {
		Capability string
		Through    []string
	}
	Requires []string
}
type projection struct {
	blueprints map[string]resolved
	nodes      map[string]doc
	edges      []Edge
}

func (p *projection) blueprint(c Catalog, key string) (resolved, error) {
	if entry, ok := p.blueprints[key]; ok {
		return entry, nil
	}
	if p.blueprints == nil {
		p.blueprints = map[string]resolved{}
	}
	value, err := c.effective(key)
	if err == nil {
		p.blueprints[key] = value
	}
	return value, err
}

func (p *projection) add(from, rel, to string, props doc) {
	if props == nil {
		props = doc{}
	}
	p.edges = append(p.edges, Edge{From: from, To: to, Relationship: rel, Properties: props})
}
func (p *projection) node(key, kind, name, alias string) {
	p.nodes[key] = doc{"id": key, "kind": kind, "name": name, "key": alias}
}
func decode(d doc, out any) error {
	dec := json.NewDecoder(bytes.NewReader(raw(d)))
	dec.DisallowUnknownFields()
	for k, v := range d {
		if v == nil || k == "" || k[:1] != strings.ToLower(k[:1]) {
			return fmt.Errorf("invalid field %q", k)
		}
	}
	return dec.Decode(out)
}
func (c Catalog) projection() (*projection, error) {
	if err := c.validateSelections(); err != nil {
		return nil, err
	}
	p := &projection{nodes: map[string]doc{}}
	for _, k := range slices.Sorted(maps.Keys(c)) {
		e := c[k]
		if err := c.projectRecord(e, p); err != nil {
			return nil, fmt.Errorf("%s: %w", k, err)
		}
	}
	if err := p.checkComposition(); err != nil {
		return nil, err
	}
	used := map[string]bool{}
	for _, edge := range p.edges {
		if edge.Relationship == "PERFORMS" {
			w, _, _ := strings.Cut(edge.To, "#")
			used[w] = true
		}
	}
	apps := map[string]string{}
	for key, e := range c {
		if e.Kind == "Application" && e.Lifecycle["current"] == true {
			apps["Application/"+e.ID] = key
		}
	}
	for _, key := range slices.Sorted(maps.Keys(c)) {
		if c[key].Kind == "Workflow" && !used[key] {
			if err := c.performers(p, key, "", apps); err != nil {
				return nil, err
			}
		}
	}
	if err := c.validateRelationships(p); err != nil {
		return nil, err
	}
	return p, nil
}

// Validate the final topology, including deferred embedded references, scoped
// edges and generated identities. Every edge must resolve to a declared rule.
func (c Catalog) validateRelationships(p *projection) error {
	type counter struct{ key, verb string }
	counts := map[counter]int{}
	performers := map[[2]string]bool{}
	seenSpecifications := map[[2]string]bool{}
	for _, e := range p.edges {
		if e.Relationship == "SPECIFIES" {
			pair := [2]string{e.From, e.To}
			if seenSpecifications[pair] {
				return fmt.Errorf("duplicate SPECIFIES %s → %s", e.From, e.To)
			}
			seenSpecifications[pair] = true
		}
		a, z := p.nodes[e.From], p.nodes[e.To]
		if a == nil || z == nil {
			return fmt.Errorf("unresolved %s %s → %s", e.Relationship, e.From, e.To)
		}
		matched := false
		for _, r := range relationshipRules {
			if r.verb != e.Relationship || !accepts(r.source, str(a["kind"]), c[e.From] != nil) || !accepts(r.target, str(z["kind"]), c[e.To] != nil) {
				continue
			}
			key := e.From
			if r.size.incoming {
				key = e.To
				group := [2]string{key, str(e.Properties["scope"])}
				if performers[group] {
					return fmt.Errorf("duplicate performer %v", group)
				}
				performers[group] = true
				counts[counter{key, r.verb}] = 1
			} else {
				counts[counter{key, r.verb}]++
			}
			matched = true
			break
		}
		if !matched {
			return fmt.Errorf("invalid %s %s → %s", e.Relationship, e.From, e.To)
		}
	}
	for _, e := range p.edges {
		if e.Relationship != "INCLUDES" || p.nodes[e.To]["kind"] != "Workflow" {
			continue
		}
		for _, v := range list(c[e.To].Specification["steps"]) {
			step := e.To + "#" + str(obj(v)["id"])
			if !performers[[2]string{step, e.From}] {
				return fmt.Errorf("missing performer for %s in %s", step, e.From)
			}
		}
	}
	for key, n := range p.nodes {
		kind := str(n["kind"])
		for _, r := range relationshipRules {
			anchor := r.source
			if r.size.incoming {
				anchor = r.target
			}
			if !accepts(anchor, kind, c[key] != nil) {
				continue
			}
			count := counts[counter{key, r.verb}]

			if !r.size.allows(count) {
				return fmt.Errorf("%s: invalid %s cardinality", key, r.verb)
			}
		}
	}
	return nil
}

func (c Catalog) projectRecord(e *Entity, p *projection) error {
	k, s := e.Key(), e.Specification
	invalid := func(reason string) error { return fmt.Errorf("invalid %s", reason) }
	if !token.MatchString(e.ID) || !recordVersion.MatchString(e.Version) || strings.TrimSpace(e.Name) == "" || e.Metadata == nil || s == nil || e.Provenance == nil || str(e.Lifecycle["status"]) == "" || number(e.Audit["sequence"]) < 1 {
		return invalid("record envelope")
	}
	for _, f := range []string{"createdAt", "updatedAt"} {
		if _, err := time.Parse(time.RFC3339, str(e.Audit[f])); err != nil {
			return invalid(f)
		}
	}
	if err := validateClassification(e); err != nil {
		return err
	}
	if err := validateGovernance(e); err != nil {
		return err
	}
	p.node(k, e.Kind, e.Name, e.alias())
	p.nodes[k]["version"] = e.Version
	identity := "Identity/" + e.Kind + "/" + e.ID
	p.node(identity, "Identity", e.ID, e.ID)
	p.add(k, "REVISION_OF", identity, nil)
	if v, ok := e.Provenance["derivedFrom"]; ok {
		ancestor := c[str(v)]
		if ancestor == nil || ancestor.Kind != e.Kind {
			return invalid("derivedFrom")
		}
		seen := map[string]bool{k: true}
		for a := ancestor; a != nil; a = c[str(a.Provenance["derivedFrom"])] {
			if seen[a.Key()] {
				return invalid("lineage cycle")
			}
			seen[a.Key()] = true
		}
		p.add(k, "DERIVED_FROM", ancestor.Key(), nil)
	}
	check := func(ref string, kinds string) bool {
		return c[ref] != nil && slices.Contains(strings.Fields(kinds), c[ref].Kind)
	}
	links := func(from, rel string, targets []string) error {
		rule := ruleFor(str(p.nodes[from]["kind"]), rel)
		if rule == nil || !rule.size.allows(len(targets)) {
			return invalid(rel + " cardinality")
		}
		for i, to := range targets {
			if c[to] == nil || !accepts(rule.target, c[to].Kind, true) || slices.Contains(targets[:i], to) {
				return invalid(rel + " reference " + to)
			}
			if c[to].Kind == "Capability" && rel != "INCLUDES" && (e.Kind == "Blueprint" || e.Kind == "Product" || e.Kind == "Platform") != (c[to].Metadata["classification"] == "Technical") {
				return invalid("wrong capability classification " + to)
			}
			p.add(from, rel, to, nil)
		}
		return nil
	}
	child := func(i int, id, name, kind string) string {
		key := k + "#" + id
		if !token.MatchString(id) || name == "" || p.nodes[key] != nil {
			return ""
		}
		p.node(key, kind, name, id)
		p.add(k, "COMPRISES", key, doc{"position": i + 1})
		return key
	}
	switch e.Kind {
	case "Capability", "InformationObject":
		var linksSpec struct{ Includes []string }
		if e.Kind == "Capability" {
			if err := decode(s, &linksSpec); err != nil {
				return err
			}
			for _, ref := range linksSpec.Includes {
				if !check(ref, "Capability") || c[ref].Metadata["classification"] != e.Metadata["classification"] {
					return invalid("capability hierarchy")
				}
			}
		} else {
			var info struct {
				Architecture, Schema doc
				Classification       string
				Includes             []string
			}
			if err := decode(s, &info); err != nil {
				return err
			}
			if info.Classification == "" && str(info.Architecture["classification"]) == "" {
				return invalid("information classification")
			}
			linksSpec.Includes = info.Includes
		}
		return links(k, "INCLUDES", linksSpec.Includes)
	case "Product":
		var v struct {
			Provides                      []string
			Architecture, Characteristics doc
		}
		if err := decode(s, &v); err != nil {
			return err
		}
		return links(k, "PROVIDES", v.Provides)
	case "Blueprint":
		var b technical
		if err := decode(s, &b); err != nil {
			return err
		}
		if b.Abstract == nil {
			return invalid("missing abstract flag")
		}
		var constraints struct {
			Fixed, Overrides []string
			Validation       doc
		}
		if b.Constraints != nil {
			if err := decode(b.Constraints, &constraints); err != nil {
				return err
			}
			keys := append(constraints.Fixed, constraints.Overrides...)
			for i, key := range keys {
				if !token.MatchString(key) || b.Configuration[key] == nil || slices.Contains(keys[:i], key) {
					return invalid("unknown or conflicting constraint " + key)
				}
			}
		}
		if v := b.Interfaces.Outputs; v != nil && obj(v) == nil && list(v) == nil {
			return invalid("expected output names or definitions")
		}
		outputs := outputNames(b.Interfaces.Outputs)
		for i, out := range outputs {
			if !token.MatchString(out) || slices.Contains(outputs[:i], out) {
				return invalid("duplicate or invalid output " + out)
			}
		}
		p.nodes[k]["abstract"] = *b.Abstract
		if b.Specializes != "" {
			if !check(b.Specializes, "Blueprint") || (b.Architecture["family"] != nil && obj(c[b.Specializes].Specification["architecture"])["family"] != b.Architecture["family"]) {
				return invalid("specialization")
			}
			p.add(k, "SPECIALIZES", b.Specializes, nil)
		}
		names := map[string]bool{}
		for _, v := range b.Includes {
			if !token.MatchString(v.ID) || names[v.ID] || (v.Product == "") == (v.Blueprint == "") {
				return invalid("Blueprint inclusion " + v.ID)
			}
			names[v.ID] = true
			ref, kind := v.Product, "Product"
			if ref == "" {
				ref, kind = v.Blueprint, "Blueprint"
			}
			if !check(ref, kind) {
				return invalid("inclusion " + ref)
			}
			p.add(k, "INCLUDES", ref, doc{"id": v.ID, "role": v.Role})
		}
		effective, err := p.blueprint(c, k)
		if err != nil {
			return err
		}
		if !*b.Abstract && len(list(effective.Specification["includes"])) == 0 {
			return invalid("concrete Blueprint needs an included or inherited Product or Blueprint")
		}
		if primary, ok := e.Metadata["primaryCapability"]; ok && !slices.ContainsFunc(list(effective.Specification["implements"]), func(v any) bool { return obj(v)["capability"] == primary }) {
			return invalid("primary capability must be implemented")
		}
		contributions := map[string]doc{}
		for _, row := range list(effective.Specification["includes"]) {
			contributions[str(obj(row)["id"])] = obj(row)

		}
		caps := []string{}
		for _, v := range b.Implements {
			for i, x := range v.Through {
				if contributions[x] == nil || slices.Contains(v.Through[:i], x) {
					return invalid("contribution " + x)
				}
				part := contributions[x]
				var support []string
				if nested := obj(part["effective"]); nested != nil {
					for _, impl := range list(nested["implements"]) {
						support = append(support, str(obj(impl)["capability"]))
					}
				} else if product := c[str(part["product"])]; product != nil {
					support = refs(product.Specification["provides"])
				}
				if len(support) == 0 {
					return invalid("missing capability evidence for " + x)
				}
				if !slices.Contains(support, v.Capability) {
					return invalid(x + " does not support " + v.Capability)
				}
			}
			caps = append(caps, v.Capability)
		}
		if err := links(k, "IMPLEMENTS", caps); err != nil {
			return err
		}
		if err := links(k, "REQUIRES", b.Requires); err != nil {
			return err
		}
		for _, name := range slices.Sorted(maps.Keys(b.Interfaces.Inputs)) {
			input := b.Interfaces.Inputs[name]
			switch v := input.(type) {
			case string, bool, float64:
			case doc:
				if _, ok := v["required"].(bool); str(v["type"]) == "" || v["required"] != nil && !ok {
					return invalid("input type " + name)
				}
				var port struct{ Requires []string }
				if err := json.Unmarshal(raw(v), &port); err != nil {
					return err
				}
				start := len(p.edges)
				if err := links(k, "REQUIRES", port.Requires); err != nil {
					return err
				}
				for _, a := range p.edges[start:] {
					a.Properties["input"] = name
				}
			default:
				return invalid("interface input " + name)
			}
		}
	case "Platform", "Application":
		var v struct {
			Includes   []string
			Provides   []string
			Components []struct {
				ID, Name, Role, Description  string
				Metadata, Interfaces         doc
				Provides, Produces, Consumes []string
				Requires                     []struct{ Target, Operation string }
				Information                  []struct{ Object, Role string }
			}
			Subsystems []struct {
				ID, Name, Description string
				Components            []string
			}
		}
		if err := decode(s, &v); err != nil {
			return err
		}
		if e.Kind == "Platform" {
			if len(v.Subsystems) > 0 || len(v.Components)+len(v.Provides)+len(v.Includes) == 0 {
				return invalid("platform requires members, components or capabilities")
			}
			seen := map[string]bool{}
			for _, r := range v.Includes {
				if !check(r, "Application") || seen[c[r].ID] {
					return invalid("application pin " + r)
				}
				seen[c[r].ID] = true
				for _, cap := range refs(c[r].Specification["provides"]) {
					p.add(k, "PROVIDES", cap, doc{"origin": "derived", "via": r})
				}
			}
			if err := links(k, "INCLUDES", v.Includes); err != nil {
				return err
			}
		} else if len(v.Components) == 0 || len(v.Includes) > 0 {
			return invalid("invalid application")
		}
		for i, cmp := range v.Components {
			if cmp.Interfaces != nil {
				outputs := obj(cmp.Interfaces["outputs"])
				if len(outputs) == 0 {
					return invalid("missing logical outputs")
				}
				for name, out := range outputs {
					if name == "" || str(obj(out)["type"]) == "" {
						return invalid("invalid logical output " + name)
					}
				}
			}
			id := child(i, cmp.ID, cmp.Name, "Component")
			if id == "" {
				return invalid("component")
			}
			if err := links(id, "PROVIDES", cmp.Provides); err != nil {
				return err
			}
			if err := links(id, "PRODUCES", cmp.Produces); err != nil {
				return err
			}
			if err := links(id, "CONSUMES", cmp.Consumes); err != nil {
				return err
			}
			seenRequirements := map[[2]string]bool{}
			for _, req := range cmp.Requires {
				pair := [2]string{req.Target, req.Operation}
				if !token.MatchString(req.Target) || req.Target == cmp.ID || seenRequirements[pair] || (req.Operation != "write" && req.Operation != "read") {
					return invalid("invalid component requirement on " + cmp.ID)
				}
				seenRequirements[pair] = true
				p.add(id, "REQUIRES", k+"#"+req.Target, doc{"operation": req.Operation})
			}
			for _, info := range cmp.Information {
				if !check(info.Object, "InformationObject") || info.Role == "" {
					return invalid("information responsibility")
				}
				p.add(info.Object, "BINDS_TO", id, doc{"role": info.Role})
			}
		}
		grouped := map[string]bool{}
		for _, group := range v.Subsystems {
			key := k + "#subsystem/" + group.ID
			if !token.MatchString(group.ID) || group.Name == "" || p.nodes[key] != nil {
				return invalid("subsystem")
			}
			p.node(key, "Subsystem", group.Name, group.ID)
			p.add(k, "COMPRISES", key, nil)
			for _, member := range group.Components {
				if !token.MatchString(member) || grouped[member] || p.nodes[k+"#"+member] == nil {
					return invalid("subsystem member " + member)
				}
				grouped[member] = true
				p.add(key, "INCLUDES", k+"#"+member, nil)
			}
		}
		return links(k, "PROVIDES", v.Provides)
	case "Workflow":
		var v struct {
			Implements []string
			Outcome    string
			Steps      []step
		}
		if err := decode(s, &v); err != nil {
			return err
		}
		if err := links(k, "IMPLEMENTS", v.Implements); err != nil {
			return err
		}
		for i, x := range v.Steps {
			id := child(i, x.ID, x.Name, "WorkflowStep")
			if id == "" {
				return invalid("step")
			}
			if err := links(id, "REQUIRES", x.Requires); err != nil {
				return err
			}
			if err := links(id, "PRODUCES", x.Produces); err != nil {
				return err
			}
			if err := links(id, "CONSUMES", x.Consumes); err != nil {
				return err
			}
			for _, t := range x.Transitions {
				if !token.MatchString(t.To) {
					return invalid("step transition")
				}
				p.add(id, "TRANSITIONS_TO", k+"#"+t.To, doc{"condition": t.Condition})
			}
		}
	case "Contract":
		return c.projectContract(e, p)
	default:
		return invalid("kind")
	}
	return nil
}

// Mixed specialization and inclusion chains must remain acyclic.
func (p *projection) checkComposition() error {
	children := map[string][]string{}
	for _, edge := range p.edges {
		if edge.Relationship == "INCLUDES" || edge.Relationship == "SPECIALIZES" {
			children[edge.From] = append(children[edge.From], edge.To)
		}
	}
	mark := map[string]byte{}
	var visit func(string) error
	visit = func(k string) error {
		if mark[k] == 1 {
			return fmt.Errorf("cyclic composition at %s", k)
		}
		if mark[k] == 2 {
			return nil
		}
		mark[k] = 1
		for _, child := range children[k] {
			if err := visit(child); err != nil {
				return err
			}
		}
		mark[k] = 2
		return nil
	}
	for k := range children {
		if err := visit(k); err != nil {
			return err
		}
	}
	return nil
}
