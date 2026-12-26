package main

import (
	"cmp"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strconv"
	"strings"
)

// A state owns only its local declarations. Rebuild imported rows from the
// selected states on each transition so removed contributions never survive.
type compositionRow struct {
	value  any
	origin string
	owner  string // immediate included Contract, empty for locally editable rows
}
type composedState struct {
	state, selections, origins, resolved doc
	rows                                 map[string][]compositionRow
	findings                             []any
	aliases                              map[string]string
	predecessor                          string
	subjects                             []string
}

var compositionGroups = []string{"implementations", "bindings", "representations", "connectivity", "direct", "workflows"}

func (c Catalog) resolveComposition(e *Entity) error {
	if err := c.prepareAgreement(e); err != nil {
		return err
	}
	spec := e.Specification
	if _, ok := spec["declarations"]; !ok {
		return nil
	}
	declarations := list(spec["declarations"])
	if len(declarations) == 0 {
		return fmt.Errorf("expected state declarations")
	}
	cache := map[string]*composedState{}
	visiting := map[string]bool{}
	var resolve func(string) (*composedState, error)
	resolve = func(ref string) (*composedState, error) {
		if completed := cache[ref]; completed != nil {
			return completed, nil
		}
		if visiting[ref] {
			return nil, fmt.Errorf("cyclic state reference %s", ref)
		}
		visiting[ref] = true
		defer delete(visiting, ref)
		key, id, _ := strings.Cut(ref, "#")
		src := c[key]
		if key == e.Key() {
			src = e
		}
		if src == nil || src.Kind != "Contract" || src.Key() != key || !token.MatchString(id) {
			return nil, fmt.Errorf("invalid Contract state reference %s", ref)
		}
		if key != e.Key() && src.Lifecycle["status"] == "Draft" {
			return nil, fmt.Errorf("cannot pin mutable draft %s", ref)
		}
		if src.Specification["declarations"] == nil {
			if err := c.prepareAgreement(src); err != nil {
				return nil, err
			}
		}
		defs := list(src.Specification["declarations"])
		if src.Specification["declarations"] == nil {
			defs = list(src.Specification["states"])
		}
		var decl doc
		for _, v := range defs {
			if obj(v)["id"] == id {
				if decl != nil {
					return nil, fmt.Errorf("duplicate state %s", ref)
				}
				decl = obj(v)
			}
		}
		if decl == nil {
			return nil, fmt.Errorf("missing Contract state %s", ref)
		}
		decl, err := normalizedDeclaration(decl, src.ID)
		if err != nil {
			return nil, err
		}
		result := &composedState{state: doc{}, selections: doc{}, origins: doc{}, rows: map[string][]compositionRow{}, findings: []any{}}
		result.aliases = map[string]string{}
		result.subjects = refs(src.Specification["specifies"])
		var inherited *composedState
		if v, ok := decl["basedOn"]; ok {
			target := str(v)
			if !strings.Contains(target, "#") {
				target = key + "#" + target
			}
			base, err := resolve(target)
			if err != nil {
				return nil, err
			}
			result.state = maps.Clone(base.state)
			inherited = base
			result.predecessor = target
			for _, k := range []string{"name", "description", "role", "sequence", "decision"} {
				delete(result.state, k)
			}
			result.selections = maps.Clone(base.selections)
			for group, rows := range base.rows {
				for _, row := range rows {
					if row.owner == "" {
						result.rows[group] = append(result.rows[group], row)
					}
				}
			}
		}
		remove := obj(decl["remove"])
		if decl["remove"] != nil && remove == nil {
			return nil, fmt.Errorf("expected removal collection on %s", ref)
		}
		for group, v := range remove {
			if (group != "includes" && !slices.Contains(compositionGroups, group)) || list(v) == nil {
				return nil, fmt.Errorf("invalid removal group %s", group)
			}
		}
		for _, name := range refs(remove["includes"]) {
			if result.selections[name] == nil {
				return nil, fmt.Errorf("missing selection %s", name)
			}
			delete(result.selections, name)
		}
		if decl["includes"] != nil && list(decl["includes"]) == nil {
			return nil, fmt.Errorf("expected includes list on %s", ref)
		}
		changed := map[string]bool{}
		for _, include := range refs(decl["includes"]) {
			target, _, _ := strings.Cut(include, "#")
			selected := c[target]
			if selected == nil || selected.Kind != "Contract" || selected.ID == src.ID || changed[selected.ID] {
				return nil, fmt.Errorf("invalid or duplicate Contract selection %s", include)
			}
			child, err := resolve(include)
			if err != nil {
				return nil, err
			}
			changed[selected.ID] = true
			if len(refs(selected.Specification["specifies"])) > 0 {
				for _, previous := range slices.Sorted(maps.Keys(result.selections)) {
					pin := result.selections[previous]
					if pin == include {
						continue
					}
					prior, err := resolve(str(pin))
					if err != nil {
						return nil, err
					}
					if !sameSubjects(child.subjects, prior.subjects) {
						if selected.ID == previous {
							return nil, fmt.Errorf("incompatible subjects on %s", include)
						}
						continue
					}
					if (changed[previous] && previous != selected.ID) || !child.descendsFrom(str(pin), cache) {
						return nil, fmt.Errorf("conflicting selection %s needs predecessor %s", include, pin)
					}
					delete(result.selections, previous)
				}
			}
			result.selections[selected.ID] = include
		}
		if err := result.importContributions(cache, inherited); err != nil {
			return nil, fmt.Errorf("%s: %w", ref, err)
		}
		for k, v := range decl {
			if k == "metadata" && obj(result.state[k]) != nil && obj(v) != nil {
				merged := maps.Clone(obj(result.state[k]))
				maps.Copy(merged, obj(v))
				v = merged
			}
			if k != "remove" && k != "includes" && k != "basedOn" && !slices.Contains(compositionGroups, k) {
				result.state[k] = v
			}
		}
		for _, group := range compositionGroups {
			for _, item := range list(remove[group]) {
				val, err := result.localRef(group, item)
				if err != nil {
					return nil, err
				}
				i := result.index(group, val)
				if i < 0 || result.rows[group][i].owner != "" {
					return nil, fmt.Errorf("cannot remove missing or incorporated %s %s", group, compositionKey(group, val))
				}
				result.rows[group] = slices.Delete(result.rows[group], i, i+1)
			}
			if decl[group] != nil && list(decl[group]) == nil {
				return nil, fmt.Errorf("expected %s list in %s", group, ref)
			}
			seen := map[string]bool{}
			for _, item := range list(decl[group]) {
				val, err := result.localRef(group, item)
				if err != nil {
					return nil, err
				}
				k := compositionKey(group, val)
				if k == "" || seen[k] {
					return nil, fmt.Errorf("invalid or duplicate %s %q in %s", group, k, ref)
				}
				seen[k] = true
				if err := result.upsert(group, compositionRow{value: val, origin: ref}, true); err != nil {
					return nil, fmt.Errorf("%s: %w", ref, err)
				}
			}
			// Preserve state equality across unchanged inheritance, including
			// external baselines. Keep imports grouped in stable owner order.
			slices.SortStableFunc(result.rows[group], func(a, b compositionRow) int { return cmp.Compare(a.owner, b.owner) })
			values := []any{}
			origins := doc{}
			for i, row := range result.rows[group] {
				if group == "implementations" && row.owner == "" && row.origin == ref {
					applyAlignmentIdentity(obj(row.value), src.ID)
				}
				k := str(obj(row.value)["id"])
				if k == "" {
					k = strconv.Itoa(i)
				}
				origins[k] = row.origin
				values = append(values, row.value)
			}
			if len(values) > 0 || result.state[group] != nil || decl[group] != nil {
				result.state[group] = values
			}
			result.origins[group] = origins
		}
		if decl["providerEvidence"] != nil {
			return nil, fmt.Errorf("providerEvidence is generated")
		}
		// Resolve each state's imported pins afresh. Inherit only local pins,
		// otherwise replaced applications would leak their dependencies.
		state := maps.Clone(result.state)
		add := func(field, pin string) {
			if !slices.Contains(refs(state[field]), pin) {
				state[field] = append(slices.Clone(list(state[field])), pin)
			}
		}
		for _, name := range slices.Sorted(maps.Keys(result.selections)) {
			child := cache[str(result.selections[name])].resolved
			for _, field := range []string{"externalReferences", "providerStates"} {
				for _, pin := range refs(child[field]) {
					if field == "providerStates" || strings.HasPrefix(pin, "Platform/") {
						add(field, pin)
					}
				}
			}
		}
		providerCatalog := c
		if len(refs(state["providerStates"])) > 0 {
			providerCatalog = maps.Clone(c)
			for _, pin := range refs(state["providerStates"]) {
				provider, err := resolve(pin)
				if err != nil {
					return nil, err
				}
				root, _, _ := strings.Cut(pin, "#")
				source := *c[root]
				source.Specification = doc{"states": []any{provider.resolved}}
				providerCatalog[root] = &source
				for _, platform := range refs(provider.resolved["platforms"]) {
					for _, v := range list(state["bindings"]) {
						key, _, ok := strings.Cut(str(obj(v)["to"]), "#")
						if ok && strings.HasPrefix(platform, key+"/") {
							add("externalReferences", platform)
						}
					}
				}
			}
			if err := providerCatalog.resolveProviders(state); err != nil {
				return nil, err
			}
		}
		if err := result.validate(c, obj(state["providers"])); err != nil {
			return nil, fmt.Errorf("%s: %w", ref, err)
		}
		delete(state, "providers")
		if len(refs(state["providerStates"])) > 0 {
			if err := providerCatalog.freezeProviders(state); err != nil {
				return nil, err
			}
			state["requires"] = state["providerStates"]
		}
		result.resolved = state
		// Older complete Application agreements predate explicit subjects.
		// Infer only the sole owner, never an arbitrary platform member.
		if len(result.subjects) == 0 && len(refs(state["platforms"])) == 0 && obj(state["boundary"])["coverage"] == "complete" {
			if apps := refs(state["applications"]); len(apps) == 1 {
				if i := strings.LastIndex(apps[0], "/"); i > 0 {
					result.subjects = []string{apps[0][:i]}
				}
			}
		}
		cache[ref] = result
		return result, nil
	}
	states := []any{}
	origins, selections, findings := doc{}, doc{}, doc{}
	for _, d := range declarations {
		id := str(obj(d)["id"])
		r, err := resolve(e.Key() + "#" + id)
		if err != nil {
			return err
		}
		state := copyState(r.resolved)
		states = append(states, state)
		origins[id], selections[id], findings[id] = r.origins, r.selections, r.findings
	}
	spec["states"], spec["origins"], spec["selections"], spec["findings"] = states, origins, selections, findings
	return nil
}

// Binding identity is the consuming input. The destination and configuration
// may change without creating a second binding.
func compositionKey(group string, v any) string {
	if s := str(v); s != "" {
		if group == "workflows" {
			if i := strings.LastIndex(s, "/"); i > 0 {
				return s[:i]
			}
		}
		return s
	}
	d := obj(v)
	switch group {
	case "bindings":
		if informationBinding(d) {
			return str(d["from"]) + " " + str(d["to"]) + " " + str(obj(d["properties"])["role"])
		}
		return str(d["from"]) + "." + str(d["input"])
	case "direct":
		return str(d["from"]) + " " + str(d["relationship"]) + " " + str(d["to"])
	case "connectivity":
		return str(d["from"]) + " " + str(d["to"])
	case "representations":
		if d["id"] == nil {
			return str(d["object"]) + " " + str(d["implementation"]) + " " + str(d["role"])
		}
	}
	return str(d["id"])
}
func (s *composedState) index(group string, v any) int {
	key := compositionKey(group, v)
	return slices.IndexFunc(s.rows[group], func(r compositionRow) bool { return compositionKey(group, r.value) == key })
}
func (s *composedState) localRef(group string, v any) (any, error) {
	d := obj(v)
	if d == nil {
		return v, nil
	}
	d = maps.Clone(d)
	for _, field := range []string{"from", "to", "implementation"} {
		address := str(d[field])
		if group == "bindings" && !informationBinding(d) && strings.Contains(address, "#") {
			var primary string
			for _, r := range s.rows["implementations"] {
				imp := obj(r.value)
				if slices.Contains(refs(imp["subjects"]), address) && alignmentRole(imp, address) == "primary" {
					if primary != "" {
						return nil, fmt.Errorf("ambiguous primary for %s", address)
					}
					primary = str(imp["id"])
				}
			}
			if primary != "" {
				d[field] = primary
				continue
			}
		}
		owner, _, ok := strings.Cut(address, "/")
		if !ok || owner == "Application" || owner == "InformationObject" || owner == "Platform" {
			continue
		}
		id := s.aliases[address]
		if id == "" {
			return nil, fmt.Errorf("unknown incorporated implementation %s", d[field])
		}
		d[field] = id
	}
	return d, nil
}
func (s *composedState) upsert(group string, row compositionRow, local bool) error {
	i := s.index(group, row.value)
	if i < 0 {
		s.rows[group] = append(s.rows[group], row)
		return nil
	}
	old := s.rows[group][i]
	// The enclosing state may pin a cross-application revision of a workflow.
	// Keep that local selection through subsequent application replacements.
	if group == "workflows" && (old.owner == "" || local) {
		if local {
			s.rows[group][i] = row
		}
		return nil
	}
	if !local || old.owner != "" {
		if reflect.DeepEqual(old.value, row.value) {
			return nil
		}
		return fmt.Errorf("conflicting incorporated %s %s", group, compositionKey(group, row.value))
	}
	if base, patch := obj(old.value), obj(row.value); base != nil && patch != nil {
		merged := maps.Clone(base)
		for k, v := range patch {
			if obj(v) != nil && obj(base[k]) != nil && !(k == "configuration" && patch["blueprint"] != nil && patch["blueprint"] != base["blueprint"]) {
				m := maps.Clone(obj(base[k]))
				maps.Copy(m, obj(v))
				merged[k] = m
			} else {
				merged[k] = v
			}
		}
		row.value = merged
	}
	s.rows[group][i] = row
	return nil
}

func (s *composedState) validate(c Catalog, providers doc) error {
	specs := map[string]doc{}
	for id, provider := range providers {
		specs[id] = obj(provider)
	}
	for _, item := range list(s.state["implementations"]) {
		r := obj(item)
		key := str(r["blueprint"])
		if c[key] == nil || c[key].Kind != "Blueprint" {
			return fmt.Errorf("invalid Blueprint pin %s", key)
		}
		effective, err := c.resolvePattern(key, map[string]bool{})
		if err != nil {
			return err
		}
		cfg, err := configured(key, effective.Specification, copyState(obj(r["configuration"])), nil, "", "")
		if err != nil {
			return err
		}
		effective.Specification["interfaces"], err = c.resolveInterfaces(effective.Specification, cfg)
		if err != nil {
			return err
		}
		specs[str(r["id"])] = effective.Specification
	}
	for _, group := range []string{"bindings", "connectivity", "representations"} {
		for index, item := range list(s.state[group]) {
			d := obj(item)
			from, to := str(d["from"]), str(d["to"])
			for _, field := range []string{"from", "to", "implementation"} {
				if id := str(d[field]); id != "" && specs[id] == nil && !strings.HasPrefix(id, "Application/") && !strings.HasPrefix(id, "Platform/") && !strings.HasPrefix(id, "InformationObject/") {
					s.findings = append(s.findings, fmt.Sprintf("%s %s references missing implementation %s", group, compositionKey(group, d), id))
				}
			}
			if group == "bindings" && specs[from] != nil && specs[to] != nil {
				b, err := resolveBinding(d, specs[from], specs[to])
				if err != nil {
					return fmt.Errorf("%s.%s → %s: %w", from, d["input"], to, err)
				}
				// Keep inferred selections pinned for inheritance. An incompatible
				// replacement must fail rather than pick a different output.
				s.rows[group][index].value = b
				list(s.state[group])[index] = b
				d = b
				if err := checkPorts(specs[from], str(d["input"]), specs[to], str(d["output"])); err != nil {
					s.findings = append(s.findings, fmt.Sprintf("%s → %s: %s", from, to, err))
				}
			}
		}
	}
	return nil
}

func sameSubjects(a, b []string) bool {
	return len(a) == len(b) && !slices.ContainsFunc(a, func(x string) bool { return !slices.Contains(b, x) })
}

func (s *composedState) descendsFrom(pin string, cache map[string]*composedState) bool {
	for s != nil && s.predecessor != "" {
		if s.predecessor == pin {
			return true
		}
		s = cache[s.predecessor]
	}
	return false
}

func rekeyContribution(row compositionRow, ids map[string]string) compositionRow {
	d := obj(row.value)
	for _, field := range []string{"from", "to", "implementation"} {
		if id := ids[str(d[field])]; id != "" && id != d[field] {
			d = maps.Clone(d)
			d[field] = id
			row.value = d
		}
	}
	return row
}

// Keep source-local IDs for authored references. Disambiguate only where
// two contributors actually use the same local name.
func (s *composedState) importContributions(cache map[string]*composedState, base *composedState) error {
	names := slices.Sorted(maps.Keys(s.selections))
	child := func(name string) *composedState { return cache[str(s.selections[name])] }
	partial := func(name string) bool {
		src := child(name)
		return obj(src.state["boundary"])["coverage"] == "partial" ||
			len(src.subjects) > 0 && !slices.ContainsFunc(src.subjects, func(subject string) bool {
				return !strings.Contains(subject, "#") && (strings.HasPrefix(subject, "Application/") || strings.HasPrefix(subject, "Platform/"))
			})
	}
	slices.SortStableFunc(names, func(a, b string) int {
		if partial(a) == partial(b) {
			return 0
		}
		if partial(a) {
			return 1
		}
		return -1
	})
	for _, name := range names {
		src := child(name)
		ids := map[string]string{}
		pin := str(s.selections[name])
		root, _, _ := strings.Cut(pin, "#")
		// A scoped plan can display the full accepted baseline as context.
		// Only decisions authored by that plan are contributions.
		inherited := func(r compositionRow) bool {
			return partial(name) && !strings.HasPrefix(r.origin, root+"#")
		}
		for _, row := range src.rows["implementations"] {
			d := obj(row.value)
			local := str(d["id"])
			id := local
			row.owner = name
			// Partial overlays replace only their predecessor's covered
			// responsibility. Preserve existing references to that responsibility.
			i := slices.IndexFunc(s.rows["implementations"], func(old compositionRow) bool {
				return responsibility(d) != "" && responsibility(obj(old.value)) == responsibility(d)
			})
			if inherited(row) {
				if i >= 0 {
					ids[local] = str(obj(s.rows["implementations"][i].value)["id"])
				}
				continue
			}
			if i >= 0 {
				old := s.rows["implementations"][i]
				if !partial(name) || old.owner == "" || !src.descendsFrom(str(s.selections[old.owner]), cache) {
					return fmt.Errorf("conflicting incorporated responsibility %s", responsibility(d))
				}
				id = str(obj(old.value)["id"])
				s.rows["implementations"] = slices.Delete(s.rows["implementations"], i, i+1)
			}
			if s.index("implementations", id) >= 0 {
				id = name + "." + id
			}
			if s.index("implementations", id) >= 0 {
				return fmt.Errorf("ambiguous incorporated id %s", id)
			}
			ids[local] = id
			s.aliases[name+"/"+local] = id
			if id != local {
				d = maps.Clone(d)
				d["id"] = id
				row.value = d
			}
			if origin := str(obj(src.origins["localIds"])[local]); origin != "" {
				local = origin
			}
			if id != local {
				if s.origins["localIds"] == nil {
					s.origins["localIds"] = doc{}
				}
				obj(s.origins["localIds"])[id] = local
			}
			s.rows["implementations"] = append(s.rows["implementations"], row)
		}
		for _, group := range compositionGroups[1:] {
			for _, row := range src.rows[group] {
				if inherited(row) {
					continue
				}
				row.owner = name
				row = rekeyContribution(row, ids)
				if i := s.index(group, row.value); partial(name) && i >= 0 {
					old := s.rows[group][i]
					if old.owner != "" && src.descendsFrom(str(s.selections[old.owner]), cache) {
						s.rows[group][i] = row
						continue
					}
				}
				if err := s.upsert(group, row, false); err != nil {
					return err
				}
			}
		}
	}
	if base == nil {
		return nil
	}
	// Retained cross-application links follow the aligned responsibility,
	// even when a successor renames the implementing Contract or local ID.
	replacements := map[string]string{}
	for _, old := range base.rows["implementations"] {
		if old.owner == "" {
			continue
		}
		was := obj(old.value)
		id := str(was["id"])
		for _, row := range s.rows["implementations"] {
			now := obj(row.value)
			if responsibility(was) == responsibility(now) {
				replacements[id] = str(now["id"])
			}
		}
		if replacements[id] == "" && s.index("implementations", id) >= 0 {
			replacements[id] = old.owner + "/" + id
		}
	}
	for _, group := range []string{"bindings", "connectivity", "representations"} {
		for i, row := range s.rows[group] {
			if row.owner == "" {
				s.rows[group][i] = rekeyContribution(row, replacements)
			}
		}
	}
	return nil
}
