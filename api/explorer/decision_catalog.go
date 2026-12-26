package main

import (
	"maps"
	"net/url"
	"slices"
	"strings"
)

type decisionRule struct {
	From    string `json:"from"`
	Type    string `json:"type"`
	To      string `json:"to"`
	Field   string `json:"field"`
	Derived bool   `json:"derived"`
}

// Validation, projection and Schema share this field-to-edge mapping. A
// Component or a named Binding is embedded in an Application or Platform.
var decisionRules = func() []decisionRule {
	rules := []decisionRule{
		{"Platform", "INCLUDES", "Application", "includes", false},
		{"Component", "PROVIDES", "Capability", "performs", false},
		{"Component", "PROVIDES", "Information", "produces", false},
		{"Component", "REQUIRES", "Information", "consumes", false},
		{"Component", "PROVIDES", "Information", "manages", false},
		{"Component", "PROVIDES", "Capability", "provides", false},
		{"Component", "REQUIRES", "Component", "requires", false},
		{"Component", "REQUIRES", "Capability", "requires.*.capabilities", false},
		{"Component", "REQUIRES", "Capability", "inputs.capabilities", false},
		{"Component", "REQUIRES", "Component", "via", true},
		{"Product", "PROVIDES", "Capability", "provides", false},
		{"Blueprint", "INCLUDES", "Product", "includes", false},
		{"Blueprint", "INCLUDES", "Blueprint", "includes", false},
		{"Blueprint", "SPECIALIZES", "Blueprint", "specializes", false},
		{"Blueprint", "PROVIDES", "Capability", "provides", false},
		{"Blueprint", "PROVIDES", "Capability", "configuration.*.enables", false},
		{"Blueprint", "REQUIRES", "Capability", "requires.*.capabilities", false},
		{"Policy", "INCLUDES", "Policy", "includes", false},
		{"Policy", "REQUIRES", "Capability", "inputs.capabilities", false},
		{"Component", "BINDS_TO", "Binding", "from", false},
	}
	for _, owner := range []string{"Application", "Platform"} {
		rules = append(rules,
			decisionRule{owner, "DEFINES", "Component", "components", true},
			decisionRule{owner, "DEFINES", "Binding", "bindings", true},
			decisionRule{owner, "PROVIDES", "Capability", "components.performs", true},
			decisionRule{owner, "PROVIDES", "Information", "components.produces", true},
			decisionRule{owner, "REQUIRES", "Information", "components.consumes", true})
	}
	for _, endpoint := range []string{"Component", "Binding"} {
		rules = append(rules, decisionRule{endpoint, "BINDS_TO", "Blueprint", "blueprint", false})
		for _, target := range []string{"Component", "Binding"} {
			rules = append(rules, decisionRule{endpoint, "BINDS_TO", target, "provider", false}, decisionRule{endpoint, "BINDS_TO", target, "bindings", false})
		}
	}
	for _, subject := range []string{"Platform", "Application", "Component", "Binding"} {
		rules = append(rules, decisionRule{"Contract", "SCOPES", subject, "scopes", false})
	}
	for _, subject := range []string{"Platform", "Application", "Component", "Blueprint", "Product", "Capability", "Information"} {
		rules = append(rules, decisionRule{"Policy", "SCOPES", subject, "scopes", false})
	}
	for _, subject := range []string{"Platform", "Application", "Component", "Blueprint", "Product", "Contract"} {
		for _, side := range []string{"inputs", "outputs"} {
			rules = append(rules, decisionRule{subject, "REQUIRES", "Policy", side + ".requirements", false})
		}
	}
	return rules
}()

func decisionRuleAllows(from, rel, to, field string) bool {
	return slices.ContainsFunc(decisionRules, func(r decisionRule) bool {
		return r.From == from && r.Type == rel && r.To == to && r.Field == field
	})
}

func (a architecture) nodeKind(key string) string {
	if a.Implementations[key] != nil && a.logical(key) == nil {
		return "Binding"
	}
	return decisionKind(key)
}

func decisionKind(key string) string {
	kind, _, _ := strings.Cut(key, "/")
	if (kind == "Platform" || kind == "Application") && strings.Contains(key, "#") {
		return "Component"
	}
	return kind
}

func logicalEdges(a architecture) []doc {
	edges, _ := logicalProjection(a)
	// Aggregate only functional exchanges and operations. Keep every contributing
	// component and its evidence instead of inferring platform ownership.
	platforms := map[string][]string{}
	for _, e := range edges {
		if e["type"] == "INCLUDES" && decisionKind(str(e["from"])) == "Platform" {
			app := str(e["to"])
			platforms[app] = append(platforms[app], str(e["from"]))
		}
	}
	rollups := map[[3]string]doc{}
	for _, e := range edges {
		rel, component, to := str(e["type"]), str(e["from"]), str(e["to"])
		if field := str(obj(e["properties"])["field"]); field != "performs" && field != "produces" && field != "consumes" {
			continue
		}
		root, _, _ := strings.Cut(component, "#")
		detail := maps.Clone(obj(e["properties"]))
		detail["component"] = component
		for _, owner := range append([]string{root}, platforms[root]...) {
			key := [3]string{owner, rel, to}
			props := rollups[key]
			if props == nil {
				props = doc{"field": "components." + str(detail["field"]), "derived": true}
				rollups[key] = props
				edges = append(edges, doc{"from": owner, "type": rel, "to": to, "properties": props})
			}
			props["evidence"] = append(list(props["evidence"]), detail)
		}
	}
	return edges
}

func (a architecture) editableDraft(key string) bool {
	if kind := decisionKind(key); kind != "Blueprint" && kind != "Policy" {
		return false
	}
	rec := a.Records[key]
	life := obj(obj(rec["metadata"])["lifecycle"])
	if life == nil {
		life = obj(rec["lifecycle"])
	}
	return life["status"] == "Draft"
}

func validateLogicalRecords(a architecture) []string {
	_, issues := logicalProjection(a)
	// Validate the composition graph once, independently of how many subjects
	// currently refer to each Policy.
	active, complete := map[string]bool{}, map[string]bool{}
	var visit func(string)
	visit = func(key string) {
		if active[key] {
			issues = append(issues, "cyclic Policy includes at "+key)
			return
		}
		if complete[key] || decisionKind(key) != "Policy" {
			return
		}
		active[key] = true
		for _, ref := range refs(a.logical(key)["includes"]) {
			visit(ref)
		}
		delete(active, key)
		complete[key] = true
	}
	for _, key := range slices.Sorted(maps.Keys(a.Records)) {
		visit(key)
	}
	return issues
}

func logicalProjection(a architecture) ([]doc, []string) {
	edges, issues := []doc{}, []string{}
	visit := func(key string, body doc) {
		kind := decisionKind(key)
		visited := map[string]bool{}
		for _, rule := range decisionRules {
			// One field may accept multiple target kinds. Visit its values once.
			if rule.From != kind || visited[rule.Field] || strings.HasPrefix(rule.Field, "components.") || rule.Type == "BINDS_TO" || rule.To == "Binding" || (kind == "Contract" && rule.Type == "SCOPES") {
				continue
			}
			visited[rule.Field] = true
			issue := func(reason string) { issues = append(issues, key+" "+rule.Field+": "+reason) }
			add := func(to string, props doc) {
				if !decisionRuleAllows(kind, rule.Type, decisionKind(to), rule.Field) {
					issue("expected existing " + rule.To + " reference, got " + to)
					return
				}
				if a.logical(to) == nil {
					issue("unknown " + decisionKind(to) + " reference " + to)
					return
				}
				// Keep the edge visible in an Assess preview, but prevent
				// a mutable definition from altering a frozen agreement.
				if a.editableDraft(to) && !a.editableDraft(key) && rule.Type != "SCOPES" {
					issue("cannot pin editable draft " + to)
				}
				if props == nil {
					props = doc{}
				}
				if v := a.Origins["logical:"+key]; props["origin"] == nil && v != "" {
					props["origin"] = v
				}
				props["field"] = rule.Field
				if rule.Derived {
					props["derived"] = true
				}
				edges = append(edges, doc{"from": key, "type": rule.Type, "to": to, "properties": props})
			}
			switch rule.Field {
			case "components":
				for _, id := range slices.Sorted(maps.Keys(obj(body["components"]))) {
					if !groupPattern.MatchString(id) {
						issue("invalid component id " + id)
					}
					add(key+"#"+id, doc{"origin": dependencyOrigin(a, key, "components", id)})
				}
			case "via":
				// Project only needs not already met by an explicit logical requirement.
				needs := decisionNeeds(a, key)
				for _, req := range list(body["requires"]) {
					delete(needs, logicalSlot(key, req))
				}
				for _, slot := range slices.Sorted(maps.Keys(needs)) {
					n := needs[slot]
					add(str(n["to"]), doc{"access": n["access"], "requirement": slot, "origin": n["origin"]})
				}
			case "inputs.requirements", "outputs.requirements":
				side, _, _ := strings.Cut(rule.Field, ".")
				requirements := obj(body[side])["requirements"]
				if requirements != nil && list(requirements) == nil {
					issue("expected a list")
				}
				for _, v := range list(requirements) {
					req := obj(v)
					to := str(v)
					if req != nil {
						for _, attr := range []string{"capability", "information"} {
							if ref, ok := req[attr]; ok && (strings.ToLower(decisionKind(str(ref))) != attr || a.logical(str(ref)) == nil) {
								issue("unknown " + attr + " " + str(ref))
							}
						}
						if flag, ok := req["propagate"]; ok {
							if _, valid := flag.(bool); !valid {
								issue("propagate must be a boolean")
							}
						}
						if _, ok := req["policy"]; !ok {
							continue // The condition is defined inline.
						}
						to = str(req["policy"])
					}
					props := doc{}
					for _, attr := range []string{"id", "capability", "information", "propagate"} {
						if value, ok := req[attr]; ok {
							props[attr] = value
						}
					}
					add(to, props)
				}
			case "inputs.capabilities":
				capabilities := obj(body["inputs"])["capabilities"]
				if capabilities != nil && list(capabilities) == nil {
					issue("expected a list")
				}
				for _, v := range list(capabilities) {
					to := str(v)
					if obj(v) != nil {
						to = str(obj(v)["capability"])
					}
					add(to, nil)
				}
			case "specializes":
				if v, ok := body["specializes"]; ok {
					add(str(v), nil)
				}
			case "configuration.*.enables", "requires.*.capabilities":
				if kind == "Component" {
					for _, req := range list(body["requires"]) {
						for _, capability := range refs(obj(req)["capabilities"]) {
							add(capability, doc{"target": decisionRef(key, req), "origin": dependencyOrigin(a, key, "requires", req)})
						}
					}
					continue
				}
				section, field, label := "configuration", "enables", "option"
				if rule.Type == "REQUIRES" {
					section, field, label = "requires", "capabilities", "requirement"
				}
				for _, id := range slices.Sorted(maps.Keys(obj(body[section]))) {
					for _, capability := range refs(obj(obj(body[section])[id])[field]) {
						add(capability, doc{label: id})
					}
				}
			default:
				v := body[rule.Field]
				if v != nil && list(v) == nil {
					issue("expected a list")
				}
				seen := map[string]bool{}
				for _, item := range list(v) {
					to, props := logicalRelation(a, key, rule, item, issue)
					if rule.Field == "requires" {
						slot := logicalSlot(key, item)
						if seen[slot] || strings.Contains(slot, "|") {
							issue("invalid or duplicate requirement " + slot)
						}
						seen[slot] = true
					}
					add(to, props)
				}
			}
		}
	}
	for _, key := range slices.Sorted(maps.Keys(a.Records)) {
		body := a.logical(key)
		visit(key, body)
		for _, id := range slices.Sorted(maps.Keys(obj(body["components"]))) {
			visit(key+"#"+id, a.logical(key+"#"+id))
		}
	}
	return edges, issues
}

func logicalSlot(key string, item any) string {
	if slot := str(obj(item)["requirement"]); slot != "" {
		return slot
	}
	return decisionRef(key, item)
}

func logicalRelation(a architecture, key string, rule decisionRule, item any, issue func(string)) (string, doc) {
	to := decisionRef(key, item)
	root, _, _ := strings.Cut(key, "#")
	props := doc{}
	if origin := a.Origins["logical:"+key+":"+rule.Field+":"+relationID(root, rule.Field, item)]; origin != "" {
		props["origin"] = origin
	}
	values := obj(item)
	if scope, ok := values["visibility"]; ok {
		if rule.Type != "PROVIDES" || !slices.Contains([]string{"private", "enterprise", "external"}, str(scope)) {
			issue("visibility belongs on a provider offering and must be private, enterprise or external")
		} else {
			props["visibility"] = scope
		}
	} else if rule.Field == "produces" || rule.Field == "performs" {
		props["visibility"] = "private"
	}
	if values == nil {
		return to, props
	}
	for _, field := range []string{"role", "requirement", "access", "operations", "capabilities"} {
		if val, ok := values[field]; ok {
			props[field] = val
		}
	}
	switch rule.To {
	case "Information":
		to = str(values["information"])
		if sources, ok := values["from"]; ok {
			if rule.Field != "produces" || len(list(sources)) == 0 {
				issue("from requires a produced Information and a list of sources")
			}
			for _, source := range refs(sources) {
				if decisionKind(source) != "Information" || a.logical(source) == nil {
					issue("unknown Information source " + source)
				}
			}
			props["from"] = sources
		}
		if transform, ok := values["transformation"]; ok {
			if str(transform) == "" || values["from"] == nil {
				issue("a named transformation requires source Information")
			}
			props["transformation"] = transform
		}
		if via, ok := values["via"]; ok {
			delivery := decisionRef(key, via)
			if rule.Field == "manages" || decisionKind(delivery) != "Component" || a.logical(delivery) == nil {
				issue("invalid delivery component " + delivery)
			} else {
				props["via"] = delivery
			}
		}
	case "Capability":
		to = str(values["capability"])
		for _, op := range refs(props["operations"]) {
			if obj(a.logical(to)["operations"])[op] == nil {
				issue("unknown operation " + to + "#" + op)
			}
		}
	}
	return to, props
}

// Include a record for every endpoint so the same result can be inspected
// from Records or Graph, even for named infrastructure with no logical owner.
func searchDecisionCatalog(history []decisionRevision, query url.Values) doc {
	head := history[len(history)-1]
	a := head.Current
	records := maps.Clone(a.Records)
	for _, draft := range history[0].Examples {
		records[agreementID(draft)] = draft
	}
	for _, rev := range history {
		if rev.Contract != nil {
			records[agreementID(rev.Contract)] = rev.Contract
		}
	}
	for key := range a.Records {
		for id, component := range obj(a.logical(key)["components"]) {
			records[key+"#"+id] = doc{"kind": "Component", "id": id, "name": obj(component)["name"], "specification": component, "parent": key}
		}
	}
	for key, selection := range a.Implementations {
		if a.nodeKind(key) != "Binding" {
			continue
		}
		owner, id, _ := strings.Cut(key, "#")
		name := str(selection["name"])
		if name == "" {
			name = id
		}
		records[key] = doc{"kind": "Binding", "id": id, "name": name, "parent": owner, "specification": selection, "origin": a.Origins["implementations:"+key]}
	}
	edges := decisionEdges(a)
	q := strings.ToLower(strings.TrimSpace(query.Get("q")))
	selected := map[string]bool{}
	entries := []doc{}
	kinds, streams, buckets := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, key := range slices.Sorted(maps.Keys(records)) {
		record := maps.Clone(records[key])
		record["key"] = key
		if record["kind"] == "Blueprint" {
			record["effective"], _ = blueprintSpec(a, key)
			record["specificationDigest"] = specDigest(&Entity{Specification: obj(record["specification"])})
		}
		if origin := a.Origins["logical:"+key]; origin != "" {
			record["origin"] = origin
		}
		md := obj(record["metadata"])
		kind, stream, bucket := str(record["kind"]), str(md["stream"]), str(md["bucket"])
		kinds[kind], streams[stream], buckets[bucket] = true, true, true
		if filter := query.Get("kind"); filter != "" && !strings.EqualFold(filter, kind) {
			continue
		}
		if filter := query.Get("stream"); filter != "" && !strings.EqualFold(filter, stream) {
			continue
		}
		if filter := query.Get("bucket"); filter != "" && !strings.EqualFold(filter, bucket) {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(strings.Join([]string{key, str(record["name"]), str(md["description"]), stream, bucket}, " ")), q) {
			continue
		}
		selected[key] = true
		entries = append(entries, record)
	}
	delete(streams, "")
	delete(buckets, "")
	edges = slices.DeleteFunc(edges, func(edge doc) bool { return !selected[str(edge["from"])] && !selected[str(edge["to"])] })
	return doc{"sequence": head.Sequence, "records": entries, "edges": edges, "schema": decisionRules,
		"facets": doc{"kinds": slices.Sorted(maps.Keys(kinds)), "streams": slices.Sorted(maps.Keys(streams)), "buckets": slices.Sorted(maps.Keys(buckets))}}
}
