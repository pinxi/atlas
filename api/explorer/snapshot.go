package main

import (
	"fmt"
	"maps"
	"math"
	"reflect"
	"slices"
	"strconv"
	"strings"
)

// A stable subject is meaningful only under the pins of its containing State.
func (c Catalog) stateSubjects(state doc) (map[string]string, error) {
	apps := map[string]string{}
	pin := func(ref string, external bool) error {
		app := c[ref]
		if app == nil || app.Kind != "Application" && !(external && app.Kind == "Platform") {
			return fmt.Errorf("invalid application pin %s", ref)
		}
		key := app.Kind + "/" + app.ID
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
		if alias := "Platform/" + platform.ID; apps[alias] != "" {
			return nil, fmt.Errorf("duplicate platform pin %s", ref)
		} else {
			apps[alias] = ref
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
	Applications, Platforms, ExternalReferences, Workflows, ProviderStates, Requires []string
	ProviderEvidence                                                                 doc
	Implementations                                                                  []struct {
		ID, Name, Blueprint, Responsibility, Role string
		Specifies                                 []struct{ Target, Role string }
		Subjects                                  []string
		Configuration, Metadata, Exports          doc
		ExternalRef                               *struct{ System, ID string }
	}
	Direct []struct {
		From, Relationship, To string
		Properties             struct{}
	}
	Bindings []struct {
		From, To, Input, Output string
		Representation          *string
		Properties              doc
	}
	Representations []struct {
		ID                           *string
		Object, Implementation, Role string
		Configuration                doc
	}
	Connectivity []struct {
		From, To, Protocol, Encryption, Transport, Authentication, Network, TLSMinimumVersion string
		Port                                                                                  *int
	}
}

func (c Catalog) projectStates(e *Entity, p *projection) error {
	eff, err := c.effective(e.Key())
	if err != nil {
		return err
	}
	for i, row := range list(e.Specification["states"]) {
		var state embeddedState
		if err := decode(projectionInput(obj(row), obj(list(eff.Specification["states"])[i])), &state); err != nil {
			return err
		}
		if state.ProviderEvidence != nil && e.Specification["declarations"] == nil {
			return fmt.Errorf("providerEvidence requires a composed state")
		}
		if state.ProviderEvidence != nil {
			copy := maps.Clone(obj(row))
			if err := c.freezeProviders(copy); err != nil {
				return err
			}
			if !reflect.DeepEqual(state.ProviderEvidence, copy["providerEvidence"]) {
				return fmt.Errorf("inconsistent provider evidence in %s", state.ID)
			}
		}
		if len(state.Applications)+len(state.Platforms) == 0 && !(i == 0 && obj(e.Specification["baseline"])["empty"] == true) {
			return fmt.Errorf("missing architecture owner pins")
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
		for _, v := range list(e.Specification["declarations"]) {
			if obj(v)["id"] != state.ID {
				continue
			}
			if base := str(obj(v)["basedOn"]); base != "" {
				if !strings.Contains(base, "#") {
					base = e.Key() + "#" + base
				}
				p.add(key, "DERIVED_FROM", base, doc{"scope": key})
			}
		}
		selections := obj(obj(e.Specification["selections"])[state.ID])
		for _, k := range slices.Sorted(maps.Keys(selections)) {
			p.add(key, "INCLUDES", str(selections[k]), doc{"scope": key})
		}
		apps, err := c.stateSubjects(obj(row))
		if err != nil {
			return err
		}
		if findings := refs(obj(e.Specification["findings"])[state.ID]); len(findings) > 0 {
			return fmt.Errorf("%s: %s", state.ID, strings.Join(findings, ", "))
		}
		origins := obj(obj(eff.Specification["origins"])[state.ID])
		if err := c.projectState(p, key, state, apps, origins, obj(list(eff.Specification["states"])[i])); err != nil {
			return fmt.Errorf("%s: %w", state.ID, err)
		}
	}
	return nil
}

func (c Catalog) projectState(p *projection, key string, s embeddedState, apps map[string]string, origins, effective doc) error {
	withOrigin := func(properties doc, group, id string) doc {
		if origin := str(obj(origins[group])[id]); origin != "" {
			properties["origin"] = origin
		}
		return properties
	}
	scoped := func() doc { return doc{"scope": key} }
	for _, ref := range append(s.Platforms, s.Applications...) {
		p.add(key, "SPECIFIES", ref, scoped())
	}
	for _, ref := range s.ProviderStates {
		p.add(key, "REQUIRES", ref, scoped())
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
	contractKey, _, _ := strings.Cut(key, "#")
	contract := c[contractKey]
	partial := s.Boundary.Coverage == "partial"
	if (!partial && s.Boundary.Coverage != "complete") || partial != (len(s.Boundary.Subjects) > 0) {
		return fmt.Errorf("invalid state boundary")
	}
	for _, alias := range slices.Sorted(maps.Keys(apps)) {
		ref := apps[alias]
		app := c[ref].Specification
		for _, row := range list(app["components"]) {
			stable := alias + "#" + str(obj(row)["id"])
			members[stable] = []string{stable}
			if !partial && !slices.Contains(s.ExternalReferences, ref) && obj(obj(row)["interfaces"]) != nil {
				if _, err := c.resolveExport(contractState(contract, s.ID, ""), key, stable, obj(row)); err != nil {
					return err
				}
			}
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
	for index, d := range s.Direct {
		actor := stateComponent(apps, d.From)
		tuple := [3]string{actor, d.Relationship, d.To}
		if exchanges[tuple] || !requested[d.From] || (d.Relationship != "PRODUCES" && d.Relationship != "CONSUMES") || c[d.To] == nil || c[d.To].Kind != "InformationObject" {
			return fmt.Errorf("invalid direct exchange %s %s %s", actor, d.Relationship, d.To)
		}
		exchanges[tuple] = true
		p.add(actor, d.Relationship, d.To, withOrigin(scoped(), "direct", strconv.Itoa(index)))
	}
	occupied := map[string]bool{}

	alignments := map[[2]string]string{}
	specs := map[string]doc{}
	used := map[string]bool{}
	resolvedSubjects := map[string]map[string]bool{}
	for index, r := range s.Implementations {
		id := key + "/" + r.ID
		bp := c[r.Blueprint]
		if !token.MatchString(r.ID) || p.nodes[id] != nil || bp == nil || bp.Kind != "Blueprint" || bp.Specification["abstract"] != false {
			return fmt.Errorf("invalid implementation %s or nonconcrete blueprint %s", r.ID, r.Blueprint)
		}
		if x := r.ExternalRef; x != nil && (x.System == "" || x.ID == "") {
			return fmt.Errorf("incomplete external reference on %s", id)
		}
		offering, err := p.blueprint(c, r.Blueprint)
		if err != nil {
			return err
		}
		if err := validateResolvedConfig(r.Blueprint, offering, r.Configuration); err != nil {
			return fmt.Errorf("%s: %w", r.ID, err)
		}
		// Conditional ports depend on the selected configuration, not family defaults.
		specs[r.ID] = maps.Clone(offering.Specification)
		specs[r.ID]["interfaces"] = obj(list(effective["implementations"])[index])["interfaces"]
		name := r.Name
		if name == "" {
			name = r.ID
		}
		p.node(id, "Implementation", name, r.ID)
		p.add(key, "COMPRISES", id, withOrigin(scoped(), "implementations", r.ID))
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
			role := r.Role
			for _, edge := range r.Specifies {
				if edge.Target == subject {
					role = edge.Role
				}
			}
			if role == "" {
				role = "primary"
			}
			if len(members[subject]) == 0 {
				return fmt.Errorf("invalid subject %s", subject)
			}
			for _, member := range members[subject] {
				if !requested[member] || local[member] || alignments[[2]string{member, role}] != "" {
					return fmt.Errorf("overlap or outside boundary %s", member)
				}
				local[member] = true

				alignments[[2]string{member, role}] = r.ID
			}
			p.add(id, "SPECIFIES", stateComponent(apps, subject), doc{"scope": key, "role": role})
			used[r.ID] = true
		}
	}
	for member := range requested {
		if alignments[[2]string{member, "primary"}] == "" {
			return fmt.Errorf("no implementation for %s in primary role", member)
		}
	}
	if err := c.checkObligations(apps, alignments, s, specs); err != nil {
		return err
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
	representationTargets := map[string]string{}
	topics := map[[2]string]bool{}
	seenRepresentations := map[[4]string]bool{}
	for index, r := range s.Representations {
		target := resolve(r.Implementation)
		identity := [4]string{r.Object, r.Role, target, str(r.Configuration["topic"])}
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
		if r.ID != nil {
			if !token.MatchString(*r.ID) || representationTargets[*r.ID] != "" {
				return fmt.Errorf("invalid or duplicate representation id %q", *r.ID)
			}
			representationTargets[*r.ID] = r.Implementation
			props["representation"] = *r.ID
		}
		topic := str(r.Configuration["topic"])
		if r.Role == "transport" || topic != "" {
			pair := [2]string{target, topic}
			if strings.TrimSpace(topic) == "" || topics[pair] {
				return fmt.Errorf("missing or duplicate topic %q on %s", topic, r.Implementation)
			}
			topics[pair] = true
			props["topic"] = topic
		}
		if value, ok := r.Configuration["partitions"]; ok {
			n := number(value)
			if topic == "" || n <= 0 || n != math.Trunc(n) {
				return fmt.Errorf("partitions require a topic and a positive integer count")
			}
			props["partitions"] = n
		}
		props["role"] = r.Role
		if src := obj(list(effective["representations"])[index]); src["derivation"] != nil {
			props["derivation"] = src["derivation"]
		}
		originKey := strconv.Itoa(index)
		if r.ID != nil {
			originKey = *r.ID
		}
		p.add(r.Object, "BINDS_TO", target, withOrigin(props, "representations", originKey))
	}
	bound := map[[2]string]bool{}
	for index, b := range s.Bindings {
		from, to := resolve(b.From), resolve(b.To)
		pair := [2]string{from, b.Input}
		if from == "" || to == "" || from == to || b.Input == "" || b.Output == "" || bound[pair] {
			return fmt.Errorf("invalid binding %s.%s → %s.%s", b.From, b.Input, b.To, b.Output)
		}
		bound[pair] = true
		target := specs[b.To]
		provider := obj(obj(effective["providers"])[b.To])
		if provider != nil {
			target = provider
		} else if strings.HasPrefix(b.To, "Platform/") {
			return fmt.Errorf("unresolved provider %s", b.To)
		}
		port := obj(obj(obj(specs[b.From]["interfaces"])["inputs"])[b.Input])
		if port["requiresGroup"] == true && strings.TrimSpace(str(b.Properties["consumerGroup"])) == "" {
			return fmt.Errorf("missing consumerGroup for %s.%s", b.From, b.Input)
		}
		if _, ok := b.Properties["consumerGroup"]; ok && port["operation"] != "subscribe" && b.Properties["operation"] != "subscribe" && !slices.Contains(refs(obj(port["connectivity"])["protocols"]), "kafka") {
			return fmt.Errorf("invalid consumerGroup on %s.%s", b.From, b.Input)
		}
		if obj(port["connectivity"])["management"] == "product" && b.Properties["mode"] == nil {
			return fmt.Errorf("missing replication mode on %s", b.From)
		}
		if err := checkPorts(specs[b.From], b.Input, target, b.Output); err != nil {
			return fmt.Errorf("%s → %s: %w", b.From, b.To, err)
		}
		props := scoped()
		props["input"] = b.Input
		props["output"] = b.Output
		if id := str(obj(list(effective["bindings"])[index])["representation"]); b.Representation == nil && id != "" {
			b.Representation = &id
		}
		if b.Representation != nil {
			if representationTargets[*b.Representation] != b.To {
				return fmt.Errorf("unknown representation %q for binding target %s", *b.Representation, b.To)
			}
			props["representation"] = *b.Representation
		}
		if management := obj(list(effective["bindings"])[index])["management"]; management != nil {
			props["management"] = management
		}
		for k, v := range b.Properties {
			if k == "connectivity" {
				continue
			}
			if b.Representation != nil && (k == "topic" || k == "value") {
				return fmt.Errorf("declare %s on the representation instead of the binding", k)
			}
			if k == "includes" && b.Input == "replicationSource" {
				continue // Information coverage is checked by the information resolver.
			} else if k == "authorization" || k == "trigger" {
				if strings.TrimSpace(str(v)) == "" {
					return fmt.Errorf("missing %s on %s", k, b.From)
				}
			} else if k == "operation" {
				input := port
				if input["type"] != "eventStream" || (input["operation"] != nil && input["operation"] != v) || (v != "subscribe" && v != "publish") || (v == "publish" && b.Properties["consumerGroup"] != nil) {
					return fmt.Errorf("invalid event operation on %s", b.From)
				}
			} else if k == "activation" {
				if v != "afterPromotion" || b.Output != "writer" {
					return fmt.Errorf("invalid activation on %s", b.From)
				}
			} else if k == "mode" {
				if b.Input != "replicationSource" || b.Output != "replicationEndpoint" || (v != "synchronous" && v != "asynchronous") {
					return fmt.Errorf("invalid replication mode or ports on %s.%s", b.From, b.Input)
				}
			} else if !slices.Contains([]string{"value", "topic", "consumerGroup"}, k) || str(v) == "" {
				return fmt.Errorf("invalid binding property %s", k)
			}
			props[k] = v
		}
		if provider != nil {
			evidence := obj(obj(provider["exports"])[b.Output])
			if evidence == nil {
				return fmt.Errorf("unresolved provider output %s.%s", b.To, b.Output)
			}
			for k, v := range evidence {
				props["provider_"+k] = v
			}
			details := maps.Clone(props)
			details["origin"] = "derived"
			details["via"] = to
			p.add(from, "BINDS_TO", str(evidence["state"])+"/"+str(evidence["implementation"]), details)
			providerKey, _, _ := strings.Cut(to, "#")
			owners := slices.Clone(s.Platforms)
			for _, subject := range slices.Sorted(maps.Keys(resolvedSubjects[b.From])) {
				owner, _, _ := strings.Cut(subject, "#")
				if !slices.Contains(owners, apps[owner]) {
					owners = append(owners, apps[owner])
				}
			}
			for _, owner := range owners {
				p.add(owner, "REQUIRES", providerKey, doc{"origin": "derived", "via": from, "scope": key, "interface": b.Output})
			}
		}
		p.add(from, "BINDS_TO", to, withOrigin(props, "bindings", strconv.Itoa(index)))
	}
	for name, spec := range specs {
		for input, rule := range obj(obj(spec["interfaces"])["inputs"]) {
			if obj(rule)["required"] == true && !bound[[2]string{key + "/" + name, input}] {
				return fmt.Errorf("missing required binding %s.%s", name, input)
			}
		}
	}
	for index, v := range list(effective["connectivity"]) {
		link := obj(v)
		from, to := resolve(str(link["from"])), resolve(str(link["to"]))
		if from == "" || to == "" || from == to {
			return fmt.Errorf("invalid connectivity %s → %s", link["from"], link["to"])
		}
		props := withOrigin(scoped(), "connectivity", strconv.Itoa(index))
		for k, v := range link {
			switch k {
			case "from", "to":
			case "evidence":
				for field, pin := range obj(v) {
					props[field] = pin
				}
			case "origin":
				props["connectivityOrigin"] = v
			default:
				props[k] = v
			}
		}
		p.add(from, "CONNECTS_TO", to, props)
	}
	for _, name := range slices.Sorted(maps.Keys(specs)) {

		if !used[name] && contract.Lifecycle["status"] != "Draft" {
			return fmt.Errorf("orphan implementation %s", name)
		}
	}
	return nil
}

func checkPorts(source doc, input string, target doc, output string) error {
	if target != nil && !slices.Contains(outputNames(obj(target["interfaces"])["outputs"]), output) {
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
	if def := obj(obj(obj(target["interfaces"])["outputs"])[output]); def != nil {
		actual = str(def["type"])
		req, service := obj(obj(port)["connectivity"]), obj(def["connectivity"])
		if protocols := refs(req["protocols"]); len(protocols) > 0 && service["protocol"] != nil && !strings.HasPrefix(str(service["protocol"]), "${") && !slices.Contains(protocols, str(service["protocol"])) {
			return fmt.Errorf("incompatible protocol for %s", output)
		}
		if req["encryption"] == "required" && strings.EqualFold(str(service["encryption"]), "none") {
			return fmt.Errorf("encryption required for %s", output)
		}
		if (req["management"] == "product") != (service["management"] == "product") {
			return fmt.Errorf("incompatible management for %s", output)
		}
		if ops := refs(obj(port)["operations"]); len(ops) > 0 && !slices.ContainsFunc(ops, func(op string) bool { return slices.Contains(refs(def["operations"]), op) }) {
			return fmt.Errorf("incompatible operations for %s and %s", input, output)
		}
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
