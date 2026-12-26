package main

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
)

func agreementID(c doc) string { return "Contract/" + str(c["id"]) + "/" + fmt.Sprint(c["version"]) }
func decisionScope(s doc, key string) bool {
	matches := func(ref string) bool { return ref != "" && (key == ref || strings.HasPrefix(key, ref+"#")) }
	if slices.ContainsFunc(refs(obj(s["scope"])["exclusions"]), matches) {
		return false
	}
	return slices.ContainsFunc(refs(s["scopes"]), matches)
}
func (a architecture) logical(key string) doc {
	root, id, component := strings.Cut(key, "#")
	spec := obj(a.Records[root]["specification"])
	if component {
		return obj(obj(spec["components"])[id])
	}
	return spec
}
func decisionRef(root string, v any) string {
	key := str(v)
	if key == "" {
		key = str(obj(v)["target"])
	}
	if strings.HasPrefix(key, "#") {
		parent, _, _ := strings.Cut(root, "#")
		return parent + key
	}
	return key
}
func dependencyOrigin(a architecture, from, field string, item any) string {
	if origin := a.Origins["logical:"+from+":"+field+":"+relationID(from, field, item)]; origin != "" {
		return origin
	}
	return a.Origins["logical:"+from]
}

func decisionNeeds(a architecture, from string) map[string]doc {
	needs := map[string]doc{}
	for _, item := range list(a.logical(from)["requires"]) {
		to := decisionRef(from, item)
		k := str(obj(item)["requirement"])
		if k == "" {
			k = to
		}
		needs[k] = doc{"origin": dependencyOrigin(a, from, "requires", item), "from": from, "to": to, "access": obj(item)["access"], "requirement": k, "capabilities": obj(item)["capabilities"], "derived": true}
	}
	for field, mode := range map[string]string{"produces": "write", "consumes": "read"} {
		for _, v := range list(a.logical(from)[field]) {
			d := obj(v)
			via := decisionRef(from, d["via"])
			if via == "" {
				continue
			}
			access := str(d["access"])
			if access == "" {
				access = mode
				if slices.Contains(capabilityIDs(a.logical(via)["provides"], false), "Capability/event-streaming") {
					if mode == "read" {
						access = "subscribe"
					} else {
						access = "publish"
					}
				}
			}
			// An explicit logical dependency already explains this delivery.
			found := false
			for _, n := range needs {
				if n["to"] == via && (n["access"] == access || n["access"] == "read-write") {
					found = true
				}
			}
			if !found {
				id := via + "/" + access
				needs[id] = doc{"origin": dependencyOrigin(a, from, field, v), "from": from, "to": via, "requirement": id, "access": access, "derived": true}
			}
		}
	}
	return needs
}
func bindingSlot(a architecture, b doc) (string, error) {
	from, to := str(b["from"]), str(b["to"])
	if from == "" || strings.Contains(from, "|") {
		return "", fmt.Errorf("binding source is required")
	}
	key := str(b["requirement"])
	if key == "" {
		var matches []string
		for id, n := range decisionNeeds(a, from) {
			if n["to"] == to {
				matches = append(matches, id)
			}
		}
		if len(matches) == 0 {
			for id, item := range obj(decisionPattern(a, from)["requires"]) {
				role := obj(item)
				if access := str(role["access"]); access != "" && str(b["access"]) != "" && access != str(b["access"]) {
					continue
				}
				matches = append(matches, id)
			}
		}
		if len(matches) > 1 {
			return "", fmt.Errorf("%s has multiple matching requirements, specify one", from)
		}
		if len(matches) == 1 {
			key = matches[0]
		} else {
			key = to
		}
	}
	if key == "" || strings.Contains(key, "|") {
		return "", fmt.Errorf("missing or invalid requirement on %s", from)
	}
	return from + "|" + key, nil
}

// Both shorthand and qualified offerings refer to the same Capability.
// A public technical dependency must be visible at the provider boundary.
func capabilityIDs(values any, acrossBoundary bool) []string {
	var ids []string
	for _, item := range list(values) {
		id := str(item)
		if qualified := obj(item); qualified != nil {
			if acrossBoundary && qualified["visibility"] == "private" {
				continue
			}
			id = str(qualified["capability"])
		}
		ids = append(ids, id)
	}
	return ids
}

func selectionCaps(a architecture, key string, seen map[string]bool) ([]string, error) {
	if seen[key] {
		return nil, fmt.Errorf("provider cycle at %s", key)
	}
	seen[key] = true
	impl := a.Implementations[key]
	if impl == nil {
		return nil, fmt.Errorf("unresolved implementation %s", key)
	}
	provider, bp := str(impl["provider"]), str(impl["blueprint"])
	if (provider == "") == (bp == "") {
		return nil, fmt.Errorf("%s must select exactly one Blueprint or provider", key)
	}
	if provider != "" {
		caps, err := selectionCaps(a, provider, seen)
		if err != nil {
			return nil, err
		}
		if offered := capabilityIDs(a.logical(provider)["provides"], strings.Split(key, "#")[0] != strings.Split(provider, "#")[0]); a.logical(provider) != nil {
			caps = slices.DeleteFunc(caps, func(c string) bool { return !slices.Contains(offered, c) })
		}
		return caps, nil
	}
	spec, err := blueprintSpec(a, bp)
	if err != nil {
		return nil, err
	}
	if spec["abstract"] == true || spec["consumable"] == false {
		return nil, fmt.Errorf("%s is abstract", bp)
	}
	for name, value := range obj(impl["configuration"]) {
		if err := validateBlueprintValue(spec, name, value); err != nil {
			return nil, fmt.Errorf("%w on %s", err, bp)
		}
	}
	caps := capabilityIDs(spec["provides"], false)
	for name, v := range obj(spec["configuration"]) {
		selected, ok := obj(impl["configuration"])[name]
		if !ok {
			selected = obj(v)["default"]
		}
		if selected == true {
			caps = append(caps, refs(obj(v)["enables"])...)
		}
	}
	return caps, nil
}
func effectiveBindings(a architecture) map[string]doc {
	out := map[string]doc{}
	for key := range a.Implementations {
		for id, need := range decisionNeeds(a, key) {
			out[key+"|"+id] = need
		}
	}
	for key, v := range a.Implementations {
		if v["blueprint"] == nil {
			continue
		}
		for id, role := range obj(decisionPattern(a, key)["requires"]) {
			slot := key + "|" + id
			if a.Bindings[slot] == nil && out[slot] == nil {
				continue
			}
			need := maps.Clone(obj(role))
			if need == nil {
				continue
			}
			need["requirement"] = id
			need["from"] = key
			if prev := out[slot]; prev != nil {
				need["to"] = prev["to"]
				need["derived"], need["origin"] = prev["derived"], prev["origin"]
				if need["access"] == nil {
					need["access"] = prev["access"]
				}
				need["capabilities"] = append(slices.Clone(list(need["capabilities"])), list(prev["capabilities"])...)
			}
			out[slot] = need
		}
	}
	for slot, v := range a.Bindings {
		b := maps.Clone(v)
		if prev := out[slot]; prev != nil {
			if b["access"] == nil {
				b["access"] = prev["access"]
			}
			b["capabilities"] = append(slices.Clone(list(prev["capabilities"])), list(v["capabilities"])...)
		}
		out[slot] = b
	}
	// Logical needs travel through the unique selected input that can
	// supply them. Never copy them onto the authored connection.
	for key := range a.Implementations {
		caps := capabilityIDs(obj(a.logical(key)["inputs"])["capabilities"], false)
		if len(caps) == 0 {
			continue
		}
		var slots []string
		for role := range obj(decisionPattern(a, key)["requires"]) {
			slot := key + "|" + role
			if out[slot] != nil {
				slots = append(slots, slot)
			}
		}
		own, _ := selectionCaps(a, key, map[string]bool{})
		for _, cap := range caps {
			// A direct Blueprint choice may already supply this input.
			if slices.Contains(own, cap) {
				continue
			}
			matches := slots
			if len(slots) > 1 {
				matches = nil
				for _, slot := range slots {
					offers, _ := selectionCaps(a, str(out[slot]["to"]), map[string]bool{})
					if slices.Contains(offers, cap) {
						matches = append(matches, slot)
					}
				}
			}
			if len(matches) == 1 {
				need := out[matches[0]]
				need["capabilities"] = append(slices.Clone(list(need["capabilities"])), cap)
			}
		}
	}
	return out
}
func validateSelection(a architecture) []string {
	issues, _ := selectionCoverage(a)
	return issues
}

// Resolve a technical promise and a consumer need separately. A feature hidden
// by a provider is not available to its clients just because a Product has it.
func selectionCoverage(a architecture) ([]string, []doc) {
	issues, coverage := []string{}, []doc{}
	check := func(subject, key string, required []string) {
		caps, err := selectionCaps(a, key, map[string]bool{})
		if err != nil {
			issues = append(issues, subject+": "+err.Error())
		}
		from, _, consumer := strings.Cut(subject, "|")
		for _, c := range required {
			status := "Supported"
			path := []string{from}
			if consumer {
				path = append(path, key)
			}
			for current := key; current != ""; {
				selection := a.Implementations[current]
				ref := str(selection["provider"])
				if ref == "" {
					if bp := str(selection["blueprint"]); bp != "" {
						path = append(path, bp)
					}
					break
				}
				if slices.Contains(path, ref) {
					break
				}
				path = append(path, ref)
				current = ref
			}
			offers := a.logical(key)
			crosses := consumer && strings.Split(from, "#")[0] != strings.Split(key, "#")[0]
			switch {
			case err != nil || a.Records[c] == nil:
				status = "Unknown"
			case obj(a.Records[c]["metadata"])["domain"] == "business":
				if !slices.ContainsFunc(list(offers["performs"]), func(v any) bool {
					visibility := str(obj(v)["visibility"])
					return obj(v)["capability"] == c && (!crosses || visibility == "enterprise" || visibility == "external")
				}) {
					status = "Unsupported"
				}
			case !slices.Contains(caps, c):
				status = "Unsupported"
			case crosses && !slices.Contains(capabilityIDs(offers["provides"], true), c):
				status = "Unsupported"
			}
			if status == "Unsupported" {
				issues = append(issues, fmt.Sprintf("%s requires %s unavailable through %s", subject, c, key))
			}
			coverage = append(coverage, doc{"subject": from, "capability": c, "status": status, "path": path})
		}
	}
	resolved := effectiveBindings(a)
	for _, key := range slices.Sorted(maps.Keys(a.Implementations)) {
		v := a.Implementations[key]
		spec := decisionPattern(a, key)
		if v["provider"] != nil {
			if ref := str(v["provider"]); a.Implementations[ref] == nil || decisionKind(ref) != "Component" {
				issues = append(issues, key+" requires a logical provider")
			}
			if v["configuration"] != nil {
				issues = append(issues, key+" cannot configure a provider")
			}
		}
		if bp := str(v["blueprint"]); bp != "" {
			if a.editableDraft(bp) {
				issues = append(issues, key+" cannot pin editable draft "+bp)
			}
			for id, role := range obj(spec["requires"]) {
				if resolved[key+"|"+id] == nil && obj(role)["optional"] != true {
					issues = append(issues, key+" missing "+id)
				}
			}
		}
		if kind := str(v["allocation"]); kind != "" && !slices.Contains(refs(obj(spec["interfaces"])["allocations"]), kind) {
			issues = append(issues, key+" unsupported allocation "+kind)
		}
		if owner := str(v["from"]); owner != "" {
			root, id, found := strings.Cut(key, "#")
			subject, _, _ := strings.Cut(owner, "#")
			if !found || !groupPattern.MatchString(id) || subject != root || a.logical(owner) == nil {
				issues = append(issues, "invalid named binding owner "+key)
			}
			if a.logical(key) != nil {
				issues = append(issues, "binding and Component collision "+key)
			}
		} else if !strings.Contains(key, "#") || a.logical(key) == nil {
			issues = append(issues, "unknown subject "+key)
		}
		check(key, key, capabilityIDs(a.logical(key)["provides"], false))
		for _, cap := range capabilityIDs(obj(a.logical(key)["inputs"])["capabilities"], false) {
			if !slices.ContainsFunc(slices.Collect(maps.Values(resolved)), func(b doc) bool { return b["from"] == key && slices.Contains(refs(b["capabilities"]), cap) }) {
				check(key, key, []string{cap})
			}
		}
	}
	for _, slot := range slices.Sorted(maps.Keys(resolved)) {
		b := resolved[slot]
		from, to := str(b["from"]), str(b["to"])
		if a.Implementations[from] == nil {
			issues = append(issues, "unknown source "+from)
		}
		role := str(b["requirement"])
		logical := decisionNeeds(a, from)[role]
		bpRole := obj(obj(decisionPattern(a, from)["requires"])[role])
		if logical != nil && logical["to"] != to {
			issues = append(issues, slot+" conflicts with logical target")
		}
		if logical == nil && bpRole == nil {
			issues = append(issues, slot+" unknown requirement")
		}
		access := str(b["access"])
		if access == "ingress" && !slices.Contains(refs(b["capabilities"]), "Capability/apigee") {
			issues = append(issues, slot+" ingress requires an API management capability")
		}
		for _, rule := range []doc{logical, bpRole} {
			if need := str(rule["access"]); need != "" && need != access {
				issues = append(issues, slot+" requires "+need+" access")
			}
		}
		if modes := refs(obj(decisionPattern(a, to)["interfaces"])["access"]); len(modes) > 0 && access != "" && !slices.Contains(modes, access) {
			issues = append(issues, slot+" unsupported access "+access+" on "+to)
		}
		check(slot, to, refs(b["capabilities"]))
	}
	slices.Sort(issues)
	return slices.Compact(issues), coverage
}

// Pin a future provider on the consuming choice, never on the provider's
// record. This is an adoption precondition. Later provider revisions are
// assessed against the consumer's needs, not against yesterday's pin.
func providerConditions(a architecture, changes []doc) []string {
	var issues []string
	for _, change := range changes {
		after := obj(change["after"])
		pin, ok := after["providerContract"]
		if !ok || change["section"] == "logical" {
			continue
		}
		key := str(after["provider"])
		if change["section"] == "bindings" {
			key = str(after["to"])
		}
		visited := map[string]bool{}
		for key != "" && !visited[key] {
			if a.Origins["implementations:"+key] == str(pin) && a.Implementations[key] != nil && strings.HasPrefix(str(pin), "Contract/") {
				break
			}
			visited[key] = true
			key = str(a.Implementations[key]["provider"])
		}
		if key == "" || visited[key] {
			issues = append(issues, fmt.Sprintf("%s awaits provider selection from %v", change["key"], pin))
		}
	}
	return issues
}
func decisionEdges(a architecture) []doc {
	edges := logicalEdges(a)
	add := func(from, rel, to string, properties doc) {
		if from == "" || to == "" {
			return
		}
		edges = append(edges, doc{"from": from, "type": rel, "to": to, "properties": properties})
	}
	for _, contract := range slices.Sorted(maps.Keys(a.Scopes)) {
		for _, subject := range a.Scopes[contract] {
			if a.logical(subject) != nil || a.Implementations[subject] != nil {
				add(contract, "SCOPES", subject, doc{"field": "scopes"})
			}
		}
	}
	// A simple choice is an edge. Only an independently addressable selection
	// has its own embedded node, under the same owner as its source.
	for _, key := range slices.Sorted(maps.Keys(a.Implementations)) {
		v := a.Implementations[key]
		origin := a.Origins["implementations:"+key]
		if a.nodeKind(key) == "Binding" {
			owner, _, _ := strings.Cut(key, "#")
			add(owner, "DEFINES", key, doc{"field": "bindings", "origin": origin, "derived": true})
			from := str(v["from"])
			if from != owner && a.Implementations[from]["provider"] != key {
				add(from, "BINDS_TO", key, doc{"field": "from", "origin": origin})
			}
		}
		for _, field := range []string{"blueprint", "provider"} {
			props := doc{"field": field, "origin": origin}
			if v["configuration"] != nil {
				props["configuration"] = v["configuration"]
			}
			if v["allocation"] != nil {
				props["allocation"] = v["allocation"]
			}
			add(key, "BINDS_TO", str(v[field]), props)
		}
	}
	resolved := effectiveBindings(a)
	for _, key := range slices.Sorted(maps.Keys(resolved)) {
		b := resolved[key]
		props := doc{"field": "bindings"}
		for _, attr := range []string{"requirement", "access", "derived", "origin"} {
			if v := b[attr]; v != nil {
				props[attr] = v
			}
		}
		if b["derived"] != true {
			props["origin"] = a.Origins["bindings:"+key]
		}
		add(str(b["from"]), "BINDS_TO", str(b["to"]), props)
	}
	return edges
}

// Merge only declared decisions, retaining independent concurrent selections.
func proposal(base, live architecture, c doc) (architecture, []doc, []string) {
	s := obj(c["specification"])
	t := obj(s["target"])
	next := deepDecision(live)

	if next.Origins == nil {
		next.Origins = map[string]string{}
	}
	if next.Scopes == nil {
		next.Scopes = map[string][]string{}
	}
	next.Scopes[agreementID(c)] = refs(s["scopes"])
	next.Records[agreementID(c)] = deepDecision(c)
	changes, issues := logicalChanges(base, live, next, c)
	for _, key := range refs(s["scopes"]) {
		if (decisionKind(key) != "Component" && decisionKind(key) != "Application" && decisionKind(key) != "Platform") || base.logical(key) == nil && next.logical(key) == nil {
			issues = append(issues, "invalid scope "+key)
		}
	}
	for k := range t {
		if k == "logical" && obj(t[k]) != nil || k == "bindings" && list(t[k]) != nil {
			continue
		}
		issues = append(issues, "invalid target field "+k)
	}
	if len(list(s["scopes"])) == 0 || t == nil {
		issues = append(issues, "scopes and target are required")
	}
	for _, side := range []string{"inputs", "outputs"} {
		for _, term := range list(obj(s[side])["requirements"]) {
			if scopes, specified := obj(term)["appliesTo"]; specified {
				if len(list(scopes)) == 0 {
					issues = append(issues, "expected subjects in "+side+".requirements.appliesTo")
				}
				for _, subject := range refs(scopes) {
					if !decisionScope(s, subject) || next.logical(subject) == nil {
						issues = append(issues, "requirement outside agreement scope: "+subject)
					}
				}
			}
		}
	}
	if s["requirements"] != nil || s["specifies"] != nil {
		issues = append(issues, "use scopes and inputs or outputs for requirements")
	}
	seen := map[string]bool{}
	set := func(section, key, subject string, old, now, value doc, dst map[string]doc) {
		id := section + ":" + key
		if seen[id] {
			issues = append(issues, "duplicate selection "+id)
			return
		}
		seen[id] = true
		if subject != "" && !decisionScope(s, subject) {
			issues = append(issues, "outside agreement scope: "+subject)
			return
		}
		if reflect.DeepEqual(old, value) || reflect.DeepEqual(now, value) {
			return
		}
		if !reflect.DeepEqual(old, now) && !reflect.DeepEqual(now, value) {
			issues = append(issues, "concurrent change to "+key)
			return
		}
		if value == nil {
			delete(dst, key)
		} else {
			dst[key] = value
		}
		next.Origins[id] = agreementID(c)
		changes = append(changes, doc{"section": section, "key": key, "before": old, "after": value})
	}
	imps, links, invalid := bindingChanges(base, list(t["bindings"]))
	issues = append(issues, invalid...)
	for _, k := range slices.Sorted(maps.Keys(imps)) {
		old, value := base.Implementations[k], imps[k]
		subject := str(old["from"])
		if subject == "" {
			subject = str(value["from"])
		}
		if subject == "" {
			subject = k
		}
		if owner := str(value["from"]); old != nil && owner != "" && owner != str(old["from"]) {
			issues = append(issues, "cannot change binding owner "+k)
		}
		if value != nil && old != nil && (value["blueprint"] == old["blueprint"] && value["provider"] == old["provider"] || sameBlueprint(str(old["blueprint"]), str(value["blueprint"]))) {
			// Configuration is a patch against the agreed selection. A replacement
			// starts from the new provider's defaults, never the previous provider.
			merged := deepDecision(old)
			maps.Copy(merged, value)
			if settings := obj(value["configuration"]); settings != nil {
				cfg := maps.Clone(obj(old["configuration"]))
				if cfg == nil {
					cfg = doc{}
				}
				for name, v := range settings {
					if obj(v)["remove"] == true {
						delete(cfg, name)
					} else {
						cfg[name] = v
					}
				}
				merged["configuration"] = cfg
			}
			value = merged
		}
		set("implementations", k, subject, old, live.Implementations[k], value, next.Implementations)
	}
	for _, b := range links {
		context := next
		if b["remove"] == true {
			context = base
		}
		k, err := bindingSlot(context, b)
		if err != nil {
			issues = append(issues, err.Error())
			continue
		}
		source := str(b["from"])
		if owner := str(next.Implementations[source]["from"]); owner != "" {
			source = owner
		} else if owner := str(live.Implementations[source]["from"]); owner != "" {
			source = owner
		}
		if b["remove"] == true {
			if base.Bindings[k] == nil || base.Bindings[k]["to"] != b["to"] {
				issues = append(issues, "unknown connection to remove "+k)
				continue
			}
			b = nil
		} else {
			_, b["requirement"], _ = strings.Cut(k, "|")
		}
		set("bindings", k, source, base.Bindings[k], live.Bindings[k], b, next.Bindings)
	}
	issues = append(issues, transitionIssues(live, next, changes)...)
	oldBindings, newBindings := effectiveBindings(live), effectiveBindings(next)
	for _, change := range changes {
		if change["section"] == "bindings" {
			k := str(change["key"])
			change["effectiveBefore"], change["effectiveAfter"] = oldBindings[k], newBindings[k]
		}
	}
	for key := range live.Implementations {
		if strings.Contains(key, "#") && next.Implementations[key] == nil && next.logical(key) != nil {
			issues = append(issues, "unresolved implementation "+key)
		}
	}
	for _, change := range changes {
		key := str(change["key"])
		if change["section"] == "logical" && strings.Contains(key, "#") && next.logical(key) != nil && next.Implementations[key] == nil {
			issues = append(issues, "unresolved implementation "+key)
		}
	}
	slices.Sort(issues)
	issues = slices.Compact(issues)
	if len(changes) == 0 {
		issues = append(issues, "no architectural changes")
	}
	return next, changes, issues
}

func transitionIssues(live, next architecture, changes []doc) []string {
	issues := providerConditions(next, changes)
	issues = append(issues, validateLogicalRecords(next)...)
	issues = append(issues, validateSelection(next)...)
	for _, row := range informationImpact(live, next, changes) {
		if row["status"] == "Blocked" {
			issues = append(issues, str(row["reason"]))
		}
	}
	return issues
}

func sameBlueprint(left, right string) bool {
	a, b := strings.Split(left, "/"), strings.Split(right, "/")
	return len(a) == 3 && len(b) == 3 && a[0] == "Blueprint" && b[0] == a[0] && b[1] == a[1]
}
