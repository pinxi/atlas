package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

// A stable subject is meaningful only under the pins of its containing State.
func (c Catalog) stateSubjects(state doc) (map[string]string, error) {
	apps := map[string]string{}
	pin := func(ref string, external bool) error {
		app := c[ref]
		if app == nil || app.Kind != "Application" {
			return fmt.Errorf("invalid application pin %s", ref)
		}
		key := "Application/" + app.ID
		if old := apps[key]; old != "" && (external || old != ref) {
			return fmt.Errorf("conflicting application pin %s", ref)
		}
		apps[key] = ref
		return nil
	}
	for _, ref := range refs(state["platforms"]) {
		platform := c[ref]
		if platform == nil || platform.Kind != "Platform" {
			return nil, fmt.Errorf("invalid platform pin %s", ref)
		}
		for _, app := range refs(platform.Specification["includes"]) {
			if err := pin(app, false); err != nil {
				return nil, err
			}
		}
	}
	for _, app := range refs(state["applications"]) {
		if err := pin(app, false); err != nil {
			return nil, err
		}
	}
	for _, app := range refs(state["externalReferences"]) {
		if err := pin(app, true); err != nil {
			return nil, err
		}
	}
	return apps, nil
}

func stateComponent(apps map[string]string, ref string) string {
	app, child, ok := strings.Cut(ref, "#")
	if !ok || apps[app] == "" || !token.MatchString(strings.TrimPrefix(child, "subsystem/")) {
		return ""
	}
	return apps[app] + "#" + child
}

func (c Catalog) performers(p *projection, key, scope string, apps map[string]string) error {
	for _, row := range list(c[key].Specification["steps"]) {
		s := obj(row)
		actor := stateComponent(apps, str(s["performer"]))
		root, id, _ := strings.Cut(actor, "#")
		if actor == "" || strings.Contains(id, "/") {
			return fmt.Errorf("missing performer %v for %s", s["performer"], key)
		}
		app := c[root].Specification
		found := false
		for _, v := range list(app["components"]) {
			cmp := obj(v)
			if cmp["id"] != id {
				continue
			}
			found = true
			for _, capability := range refs(s["requires"]) {
				if !slices.Contains(refs(app["provides"]), capability) && !slices.Contains(refs(cmp["provides"]), capability) {
					return fmt.Errorf("%s does not provide %s", actor, capability)
				}
			}
		}
		if !found {
			return fmt.Errorf("unknown performer %s", actor)
		}
		props := doc{}
		if scope != "" {
			props["scope"] = scope
		}
		p.add(actor, "PERFORMS", key+"#"+str(s["id"]), props)
	}
	return nil
}

type embeddedState struct {
	ID, Name, Description, Role, Decision string
	Sequence                              int
	Metadata                              doc
	Boundary                              struct {
		Coverage string
		Subjects []string
	}
	Applications, Platforms, ExternalReferences, Workflows []string
	Realizations                                           []struct {
		ID, Name, Blueprint, Responsibility string
		Subjects                            []string
		Configuration, Metadata             doc
		ExternalRef                         *struct{ System, ID string }
	}
	Direct []struct {
		From, Relationship, To string
		Properties             struct{}
	}
	Bindings []struct {
		From, To, Input, Output string
		Properties              doc
	}
	Representations []struct {
		Object, Implementation, Role string
		Configuration                doc
	}
	Connectivity []struct {
		From, To, Protocol, Encryption string
		Port                           *int
	}
}

func (c Catalog) projectStates(e *Entity, p *projection) error {
	for _, row := range list(e.Specification["states"]) {
		var state embeddedState
		if err := decode(obj(row), &state); err != nil {
			return err
		}
		key := e.Key() + "#" + state.ID
		if !token.MatchString(state.ID) || p.nodes[key] != nil {
			return fmt.Errorf("invalid or duplicate state %s", key)
		}
		name := state.Name
		if name == "" {
			name = state.ID
		}
		p.node(key, "ArchitectureState", name, state.ID)
		props := doc{"role": state.Role, "scope": key}
		if state.Decision != "" {
			props["decision"] = state.Decision
		}
		if state.Sequence > 0 {
			props["sequence"] = state.Sequence
		}
		p.add(e.Key(), "COMPRISES", key, props)
		apps, err := c.stateSubjects(obj(row))
		if err != nil {
			return err
		}
		if err := c.projectState(p, key, state, apps); err != nil {
			return fmt.Errorf("%s: %w", state.ID, err)
		}
	}
	return nil
}

func (c Catalog) projectState(p *projection, key string, s embeddedState, apps map[string]string) error {
	scoped := func() doc { return doc{"scope": key} }
	for _, ref := range append(s.Platforms, s.Applications...) {
		p.add(key, "SPECIFIES", ref, scoped())
	}
	for _, ref := range s.ExternalReferences {
		p.add(key, "REQUIRES", ref, scoped())
	}
	workflows := map[string]bool{}
	for _, ref := range s.Workflows {
		w := c[ref]
		if w == nil || w.Kind != "Workflow" || workflows[w.ID] {
			return fmt.Errorf("invalid workflow pin %s", ref)
		}
		workflows[w.ID] = true
		p.add(key, "INCLUDES", ref, scoped())
		if err := c.performers(p, ref, key, apps); err != nil {
			return err
		}
	}

	// Build the boundary before resolving any selection or external endpoint.
	members := map[string][]string{}
	logical := map[[2]string][]string{}
	external := map[string]bool{}
	requested := map[string]bool{}
	partial := s.Boundary.Coverage == "partial"
	if (!partial && s.Boundary.Coverage != "complete") || partial != (len(s.Boundary.Subjects) > 0) {
		return fmt.Errorf("invalid state boundary")
	}
	for alias, ref := range apps {
		app := c[ref].Specification
		for _, row := range list(app["components"]) {
			stable := alias + "#" + str(obj(row)["id"])
			members[stable] = []string{stable}
			for _, entry := range list(obj(row)["information"]) {
				info := obj(entry)
				pair := [2]string{str(info["object"]), str(info["role"])}
				logical[pair] = append(logical[pair], stable)
			}
			if slices.Contains(s.ExternalReferences, ref) {
				external[stable] = true
			} else if !partial {
				requested[stable] = true
			}
		}
		for _, row := range list(app["subsystems"]) {
			group := obj(row)
			stable := alias + "#subsystem/" + str(group["id"])
			for _, id := range refs(group["components"]) {
				members[stable] = append(members[stable], alias+"#"+id)
			}
		}
	}
	for _, subject := range s.Boundary.Subjects {
		if len(members[subject]) == 0 {
			return fmt.Errorf("missing boundary subject %s", subject)
		}
		for _, member := range members[subject] {
			if external[member] || requested[member] {
				return fmt.Errorf("conflicting subject %s", member)
			}
			requested[member] = true
		}
	}
	exchanges := map[[3]string]bool{}
	for _, d := range s.Direct {
		actor := stateComponent(apps, d.From)
		tuple := [3]string{actor, d.Relationship, d.To}
		if exchanges[tuple] || !requested[d.From] || (d.Relationship != "PRODUCES" && d.Relationship != "CONSUMES") || c[d.To] == nil || c[d.To].Kind != "InformationObject" {
			return fmt.Errorf("invalid direct exchange %s %s %s", actor, d.Relationship, d.To)
		}
		exchanges[tuple] = true
		p.add(actor, d.Relationship, d.To, scoped())
	}
	occupied := map[string]bool{}
	coverage := map[string]bool{}
	implicit := map[string]bool{}
	specs := map[string]doc{}
	used := map[string]bool{}
	resolvedSubjects := map[string]map[string]bool{}
	for _, r := range s.Realizations {
		id := key + "/" + r.ID
		bp := c[r.Blueprint]
		if !token.MatchString(r.ID) || p.nodes[id] != nil || bp == nil || bp.Kind != "Blueprint" || bp.Specification["abstract"] != false {
			return fmt.Errorf("invalid realization %s or nonconcrete blueprint %s", r.ID, r.Blueprint)
		}
		if x := r.ExternalRef; x != nil && (x.System == "" || x.ID == "") {
			return fmt.Errorf("incomplete external reference on %s", id)
		}
		effective, err := p.blueprint(c, r.Blueprint)
		if err != nil {
			return err
		}
		if err := validateResolvedConfig(r.Blueprint, effective, r.Configuration); err != nil {
			return fmt.Errorf("%s: %w", r.ID, err)
		}
		specs[r.ID] = effective.Specification
		name := r.Name
		if name == "" {
			name = r.ID
		}
		p.node(id, "Realization", name, r.ID)
		p.add(key, "COMPRISES", id, scoped())
		p.add(id, "REQUIRES", r.Blueprint, scoped())
		if r.Responsibility != "" {
			if occupied[r.Responsibility] {
				return fmt.Errorf("duplicate responsibility %s", r.Responsibility)
			}
			occupied[r.Responsibility] = true
		}
		local := map[string]bool{}
		resolvedSubjects[r.ID] = local
		for _, subject := range r.Subjects {
			if len(members[subject]) == 0 {
				return fmt.Errorf("invalid subject %s", subject)
			}
			for _, member := range members[subject] {
				if !requested[member] || local[member] || implicit[member] || (coverage[member] && r.Responsibility == "") {
					return fmt.Errorf("overlap or outside boundary %s", member)
				}
				local[member] = true
				coverage[member] = true
				implicit[member] = r.Responsibility == ""
			}
			p.add(id, "SPECIFIES", stateComponent(apps, subject), scoped())
			used[r.ID] = true
		}
	}
	for member := range requested {
		if !coverage[member] {
			return fmt.Errorf("no realization for %s", member)
		}
	}
	resolve := func(ref string) string {
		if specs[ref] != nil {
			used[ref] = true
			return key + "/" + ref
		}
		if len(members[ref]) == 1 && !requested[ref] && !strings.Contains(ref, "#subsystem/") {
			return stateComponent(apps, ref)
		}
		return ""
	}
	bound := map[[2]string]bool{}
	for _, b := range s.Bindings {
		from, to := resolve(b.From), resolve(b.To)
		pair := [2]string{from, b.Input}
		if from == "" || to == "" || from == to || b.Input == "" || b.Output == "" || bound[pair] {
			return fmt.Errorf("invalid binding %s.%s → %s.%s", b.From, b.Input, b.To, b.Output)
		}
		bound[pair] = true
		if err := checkPorts(specs[b.From], b.Input, specs[b.To], b.Output); err != nil {
			return fmt.Errorf("%s → %s: %w", b.From, b.To, err)
		}
		props := scoped()
		props["input"] = b.Input
		props["output"] = b.Output
		for k, v := range b.Properties {
			if !slices.Contains([]string{"value", "topic", "consumerGroup"}, k) || str(v) == "" {
				return fmt.Errorf("invalid binding property %s", k)
			}
			props[k] = v
		}
		p.add(from, "BINDS_TO", to, props)
	}
	for name, spec := range specs {
		for input, rule := range obj(obj(spec["interfaces"])["inputs"]) {
			if obj(rule)["required"] == true && !bound[[2]string{key + "/" + name, input}] {
				return fmt.Errorf("missing required binding %s.%s", name, input)
			}
		}
	}
	seenRepresentations := map[[3]string]bool{}
	for _, r := range s.Representations {
		target := resolve(r.Implementation)
		identity := [3]string{r.Object, r.Role, target}
		if seenRepresentations[identity] || target == "" || c[r.Object] == nil || c[r.Object].Kind != "InformationObject" || r.Role == "" {
			return fmt.Errorf("invalid representation %s → %s", r.Object, r.Implementation)
		}
		props := scoped()
		seenRepresentations[identity] = true
		// An explicit logical responsibility constrains physical selections
		// with that same role. Other representations remain independent.
		owners := logical[[2]string{r.Object, r.Role}]
		if len(owners) > 0 && !slices.ContainsFunc(owners, func(subject string) bool {
			return resolvedSubjects[r.Implementation][subject] || r.Implementation == subject
		}) {
			return fmt.Errorf("%s representation of %s contradicts logical responsibility", r.Role, r.Object)
		}
		props["role"] = r.Role
		p.add(r.Object, "BINDS_TO", target, props)
	}
	for _, link := range s.Connectivity {
		from, to := resolve(link.From), resolve(link.To)
		if from == "" || to == "" || from == to || strings.TrimSpace(link.Protocol) == "" {
			return fmt.Errorf("invalid connectivity %s → %s", link.From, link.To)
		}
		props := scoped()
		props["protocol"] = link.Protocol
		if link.Encryption != "" {
			props["encryption"] = link.Encryption
		}
		if link.Port != nil {
			if *link.Port < 1 || *link.Port > 65535 {
				return fmt.Errorf("invalid port")
			}
			props["port"] = *link.Port
		}
		p.add(from, "CONNECTS_TO", to, props)
	}
	for _, name := range slices.Sorted(maps.Keys(specs)) {
		if !used[name] {
			return fmt.Errorf("orphan realization %s", name)
		}
	}
	return nil
}

func checkPorts(source doc, input string, target doc, output string) error {
	if target != nil && !slices.Contains(refs(obj(target["interfaces"])["outputs"]), output) {
		return fmt.Errorf("missing output %s", output)
	}
	if source == nil {
		return nil
	}
	port := obj(obj(source["interfaces"])["inputs"])[input]
	typ := str(port)
	if x := obj(port); x != nil {
		typ = str(x["type"])
	}
	if typ == "" {
		return fmt.Errorf("missing or fixed input %s", input)
	}
	if target == nil {
		return nil
	}
	actual := "endpoint"
	switch {
	case strings.HasSuffix(strings.ToLower(output), "arn"):
		actual = "arn"
	case output == "port":
		actual = "integer"
	case output == "securityGroup":
		actual = "security-group-id"
	}
	if typ != actual {
		return fmt.Errorf("mismatched %s %s to %s %s", input, typ, output, actual)
	}
	for _, capability := range refs(obj(port)["requires"]) {
		if !slices.ContainsFunc(list(target["implements"]), func(row any) bool { return obj(row)["capability"] == capability || str(row) == capability }) {
			return fmt.Errorf("missing required capability %s", capability)
		}
	}
	return nil
}
