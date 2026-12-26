package main

import (
	"cmp"
	_ "embed"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"sort"
	"strings"
)

// Layout, navigation and labels used by the original diagram routes.
// No editable technical definitions or bindings are read from this file.
//
//go:embed presentation.json
var presentation []byte

func (c Catalog) blueprintMetadata(e *Entity) doc {
	owner := str(e.Metadata["owner"])
	status := str(e.Lifecycle["status"])
	meta := doc{"owner": owner, "purpose": e.Metadata["purpose"], "guidance": e.Metadata["guidance"], "digest": specDigest(e), "reviews": e.Governance["reviews"], "lifecycle": status, "provider": e.Metadata["provider"], "hosting": e.Metadata["hosting"], "current": e.Lifecycle["current"]}
	// Variants are discoverable under the capability of their root pattern.
	for e.Specification["specializes"] != nil {
		parent := c[str(e.Specification["specializes"])]
		if parent == nil {
			break
		}
		e = parent
	}
	key := str(e.Metadata["primaryCapability"])
	if implementations := list(e.Specification["implements"]); key == "" && len(implementations) == 1 {
		key = str(obj(implementations[0])["capability"])
	}
	if cap := c[key]; cap != nil {
		meta["capability"], meta["bucket"], meta["stream"] = cap.Name, cap.Metadata["bucket"], cap.Metadata["stream"]
	}
	return meta
}

func localPart(reference any) string {
	_, k, _ := strings.Cut(str(reference), "#")
	return k
}

func (c Catalog) workspace() (*workspace, error) {
	w := &workspace{Catalog: c, Apps: map[string]app{}}
	if err := json.Unmarshal(presentation, &w.Data); err != nil {
		return nil, err
	}
	var invalid error
	get := func(ref any) *Entity {
		if e := c[str(ref)]; e != nil {
			return e
		}
		if invalid == nil {
			invalid = fmt.Errorf("missing compatibility reference %v", ref)
		}
		return &Entity{}
	}
	first := func(refs any) *Entity {
		for _, ref := range list(refs) {
			return get(ref)
		}
		return get(nil)
	}
	owner := func(e *Entity) string {
		return str(e.Metadata["owner"])
	}
	selected := map[string]doc{}
	connections := doc{}
	stateItems := doc{}
	w.Data["stateItems"] = stateItems
	w.Data["connections"] = connections
	selectedKeys := map[string]string{}
	aliases := func(v any) []string {
		out := []string{}
		for _, r := range list(v) {
			out = append(out, get(r).alias())
		}
		return out
	}
	platformRecords := map[string]string{}
	catalog, services, defs, platforms, snapshots := records{}, records{}, records{}, records{}, records{}
	workflows, objects, activities := records{}, records{}, records{}
	roles := map[string]string{}
	plans := map[string]doc{}
	w.Data["orderContracts"] = plans
	agreements := map[string]doc{}
	w.Data["agreements"] = agreements
	specs := map[string]doc{}
	w.Data["orderDefinitions"] = specs
	// A local component ID can be reused by different applications.
	for _, e := range c {
		if e == nil {
			return nil, fmt.Errorf("nil catalog record")
		}
		if e.Kind == "Application" {
			for _, row := range list(e.Specification["components"]) {
				component := obj(row)
				roles[e.Key()+"#"+str(component["id"])] = str(component["role"])
			}
		}
	}
	for _, e := range c {
		k, s := e.alias(), e.Specification
		switch e.Kind {
		case "Blueprint":
			resolved, err := c.effective(e.Key())
			if err != nil {
				return nil, err
			}
			eff := resolved.Specification
			arch, iface := obj(eff["architecture"]), obj(eff["interfaces"])
			resources := []string{}
			for _, inc := range list(eff["includes"]) {
				sel := obj(inc)
				if sel["product"] == nil {
					continue
				}
				prod := get(sel["product"])
				nodes := list(sel["resources"])
				if len(nodes) == 0 {
					icon := cmp.Or(str(prod.Metadata["icon"]), str(e.Metadata["icon"]), "vpc")
					nodes = []any{doc{"id": "product-" + prod.ID, "name": prod.Name, "icon": icon, "type": "product"}}
				}
				for _, res := range nodes {
					node := obj(res)
					alias := str(node["id"])
					resources = append(resources, alias)
					defs[alias] = raw(doc{"ref": prod.Key(), "productRef": prod.Key(), "metadata": prod.Metadata, "name": node["name"], "service": prod.Specification, "version": prod.Version})
					row := []string{str(node["name"]), str(node["icon"]), prod.Name}
					if node["type"] != alias {
						row = append(row, str(node["type"]))
					}
					services[alias] = raw(row)
				}
			}
			inputs := doc{}
			for f, v := range obj(iface["inputs"]) {
				if d := obj(v); d != nil {
					v = d["type"]
				}
				inputs[f] = v
			}
			if iface == nil {
				iface = doc{"inputs": doc{}, "outputs": []any{}}
				eff["interfaces"] = iface
			}
			effectiveYaml := render(eff)
			legacyOutputs := outputNames(obj(s["interfaces"])["outputs"])
			if obj(iface["outputs"]) != nil {
				legacyOutputs = outputNames(iface["outputs"])
				if slices.Contains(legacyOutputs, "writer") {
					legacyOutputs = append([]string{"writer"}, slices.DeleteFunc(legacyOutputs, func(name string) bool { return name == "writer" })...)
				}
				iface["outputs"] = legacyOutputs
			}
			bp := doc{"id": e.ID, "name": e.Name, "version": e.Version, "metadata": c.blueprintMetadata(e), "icon": e.Metadata["icon"], "family": arch["family"], "inputs": inputs, "outputs": legacyOutputs, "services": resources, "definition": s, "effective": eff}
			if arch["ingress"] != nil {
				bp["ingress"] = arch["ingress"]
			}
			bp["record"] = e.Key()
			bp["definitionYaml"] = render(s)
			bp["effectiveYaml"] = effectiveYaml
			bp["origins"] = resolved.Origins
			catalog[k] = raw(bp)
			if k == "compute" {
				w.Data["defaults"] = eff["configuration"]
			}
		case "Platform":
			if e.Lifecycle["current"] != true || len(list(s["includes"])) == 0 {
				continue
			}
			platforms[k] = raw(doc{"record": e.Key(), "title": e.Name, "owner": owner(e), "apps": aliases(s["includes"]), "states": e.Metadata["states"]})
		case "Workflow":
			var f workflow
			if err := json.Unmarshal(raw(s), &f); err != nil {
				return nil, err
			}
			f.ID = k
			f.Name = e.Name
			for i := range f.Steps {
				step := &f.Steps[i]
				step.Performer = localPart(step.Performer)
				for n, r := range step.Requires {
					step.Requires[n] = get(r).Name
				}
				for _, items := range [][]string{step.Produces, step.Consumes} {
					for n, r := range items {
						items[n] = get(r).alias()
					}
				}
			}
			workflows[k] = raw(f)
		case "InformationObject":
			if k == "transaction-completed" {
				if item := obj(obj(w.Data["items"])["event"]); item != nil {
					item["yaml"] = render(doc{"type": e.Kind, "version": e.Version, "classification": obj(s["architecture"])["classification"]})
				}
			}
			objects[k] = raw(information{ID: k, Name: e.Name, Classification: str(obj(s["architecture"])["classification"]), Version: e.Version})
		case "Contract":
			if e.Lifecycle["supersededBy"] != nil {
				continue
			}
			effective, err := c.effective(e.Key())
			if err != nil {
				return nil, err
			}
			names := []string{}
			stages := doc{}
			for _, row := range list(s["states"]) {
				state := obj(row)
				if ps := refs(state["platforms"]); len(ps) > 0 && len(list(get(ps[0]).Specification["includes"])) == 0 {
					continue
				}
				label := str(state["id"])
				meta := obj(state["metadata"])
				for _, ref := range slices.Concat(refs(state["applications"]), refs(state["platforms"])) {
					name := get(ref).Name
					if !slices.Contains(names, name) {
						names = append(names, name)
					}
				}
				if e.ID == "orders" {
					for stage, v := range obj(w.Data["states"]) {
						if obj(v)["id"] == label {
							stages[stage] = e.ID + "@" + label
						}
					}
				}
				// S5 is pinned to the proposed Orders revision by Ecommerce P5.
				if e.Lifecycle["current"] != true && !(e.ID == "orders" && label == "S5" && e.Version == "1.1.0") {
					continue
				}
				if obj(state["boundary"])["coverage"] == "partial" {
					continue
				}
				id := e.ID + "/" + label
				if len(list(state["platforms"])) > 0 {
					id = first(state["platforms"]).alias() + "/" + label
				} else if len(list(state["applications"])) == 1 {
					id = first(state["applications"]).ID + "/" + label
				}
				resolvedState := contractState(&Entity{Specification: effective.Specification}, label, "")

				state = maps.Clone(state)
				state["representations"] = resolvedState["representations"]
				state["bindings"] = resolvedState["bindings"]
				selected[id] = state
				selectedKeys[e.Key()+"#"+label] = id
				items := map[string]doc{}
				slots := canvasEndpoints(state)
				endpoint := func(key string) string { return cmp.Or(slots[key], key) }
				resources := doc{}
				for _, x := range list(state["implementations"]) {
					item := obj(x)
					key := str(item["id"])
					items[key] = item
					slot := slots[key]
					if slot == "" {
						continue
					}
					entry := maps.Clone(obj(obj(w.Data["items"])[slot]))
					if entry == nil {
						continue
					}
					entry["name"], entry["implementation"], entry["blueprint"] = item["name"], key, item["blueprint"]
					entry["yaml"] = render(item)
					effective := maps.Clone(item)
					for _, r := range list(resolvedState["implementations"]) {
						if obj(r)["id"] == key {
							effective = maps.Clone(obj(r))
							break
						}
					}
					for _, v := range list(resolvedState["bindings"]) {
						b := obj(v)
						if b["from"] != key {
							continue
						}
						if export := obj(obj(resolvedState["providerEvidence"])[str(b["to"])+"."+str(b["output"])]); export != nil {
							effective["provider"] = export
						}
					}
					entry["effectiveYaml"] = render(effective)
					resources[slot] = entry
				}
				if len(resources) > 0 {
					stateItems[id] = resources
				}
				subject := func(id any) string {
					refs := refs(items[str(id)]["subjects"])
					if len(refs) > 0 {
						return refs[0]
					}
					return ""
				}
				paths := []doc{}
				for _, edge := range list(resolvedState["connectivity"]) {
					link := maps.Clone(obj(edge))
					link["from"] = endpoint(str(link["from"]))
					link["to"] = endpoint(str(link["to"]))
					link["source"] = subject(link["from"])
					link["target"] = subject(link["to"])
					paths = append(paths, link)
				}
				connections[id] = paths
				if len(list(state["platforms"])) > 0 {
					a := first(state["platforms"])
					platformRecords[id] = a.Key()
					p := scope{Platform: a.alias(), Pin: label, Members: map[string]string{}, Bindings: [][]string{}}
					for _, selection := range obj(obj(s["selections"])[label]) {
						contract, st, _ := strings.Cut(str(selection), "#")
						for _, app := range refs(contractState(c[contract], st, "")["applications"]) {
							appID := c[app].ID
							p.Members[appID] = appID + "/" + st
						}
					}
					for appID, pin := range obj(meta["members"]) {
						p.Members[appID] = appID + "/" + str(pin)
					}
					topics := map[string]string{}
					for _, rep := range list(state["representations"]) {
						if key := str(obj(rep)["id"]); key != "" {
							topics[key] = str(obj(obj(rep)["configuration"])["topic"])
						}
					}
					for _, x := range list(state["bindings"]) {
						b := obj(x)
						f := subject(b["from"])
						t := items[str(b["to"])]
						if f == "" || t == nil || slots[str(b["to"])] == "" || a.ID != "banking" {
							continue
						}
						appID, _, _ := strings.Cut(strings.TrimPrefix(f, "Application/"), "#")
						p.Bindings = append(p.Bindings, []string{appID, localPart(f), str(b["input"]), str(t["name"]), cmp.Or(str(obj(b["properties"])["consumerGroup"]), topics[str(b["representation"])], str(obj(b["properties"])["value"]))})
					}
					w.Scopes = append(w.Scopes, p)
					continue
				}
				for _, member := range refs(state["applications"]) {
					a := get(member)
					id := a.ID + "/" + label
					owns := func(ref string) bool { return strings.HasPrefix(ref, "Application/"+a.ID+"#") }
					if len(list(state["applications"])) > 1 {
						selected[id] = state
						internal := []doc{}
						for _, edge := range paths {
							if owns(str(edge["source"])) && owns(str(edge["target"])) {
								internal = append(internal, edge)
							}
						}
						connections[id] = internal
					}
					groups := refs(w.Data["groups"])
					pins := make([]int, len(groups))
					definitions := doc{}
					parts := []doc{}
					links := [][]string{}
					direct := []declaration{}
					for _, x := range list(state["implementations"]) {
						r := obj(x)
						comp := localPart(subject(r["id"]))
						if comp == "" || !owns(subject(r["id"])) {
							continue
						}
						group := str(obj(r["metadata"])["group"])
						rev := int(number(obj(r["metadata"])["revision"]))
						if index := slices.Index(groups, group); index >= 0 {
							pins[index] = rev
						}
						if definitions[group] == nil {
							definitions[group] = doc{"specifies": a.Key(), "components": []any{}}
						}
						sub := obj(definitions[group])
						sub["components"] = append(list(sub["components"]), doc{"id": comp, "name": r["name"], "specifies": a.Key() + "#" + comp, "requires": []string{str(r["blueprint"])}, "configuration": r["configuration"]})
						parts = append(parts, doc{"key": comp, "name": r["name"], "group": group, "rev": rev, "role": roles[a.Key()+"#"+comp], "bp": get(r["blueprint"]).alias()})
					}
					if a.ID == "orders" {
						specs[label] = definitions
						for _, v := range obj(w.Data["states"]) {
							if obj(v)["id"] == label {
								obj(v)["pins"] = pins
								obj(v)["snapshotVersion"] = meta["version"]
								obj(v)["version"] = a.Version
							}
						}
					}
					for _, x := range list(state["bindings"]) {
						b := obj(x)
						from, to := localPart(subject(b["from"])), localPart(subject(b["to"]))
						if from == "" || to == "" || !owns(subject(b["from"])) || !owns(subject(b["to"])) {
							continue
						}
						link := []string{from, str(b["input"]), to, str(b["output"])}
						links = append(links, link)
					}
					for _, z := range list(a.Specification["components"]) {
						cmp := obj(z)
						for _, verb := range []string{"consumes", "produces"} {
							for _, ref := range refs(cmp[verb]) {
								direct = append(direct, declaration{str(cmp["id"]), strings.ToUpper(verb), get(ref).alias()})
							}
						}
					}
					for _, d := range list(state["direct"]) {
						x := obj(d)
						if !owns(str(x["from"])) {
							continue
						}
						direct = append(direct, declaration{localPart(x["from"]), str(x["relationship"]), get(x["to"]).alias()})
					}
					flows := aliases(state["workflows"])
					if len(list(state["applications"])) > 1 {
						flows = nil
					} // Cross-application steps stay on the combined state.
					activities[id] = raw(doc{"workflows": flows, "direct": direct})
					snapshots[id] = raw(doc{"record": a.Key(), "name": a.Name, "owner": owner(a), "cap": first(a.Specification["provides"]).Name, "snapshot": label, "parts": parts, "links": links, "flow": meta["flow"]})
					var view app
					if err := json.Unmarshal(snapshots[id], &view); err != nil {
						return nil, err
					}
					w.Apps[id] = view
				}
			}
			agreements[e.Key()] = doc{"name": e.Name, "subjects": strings.Join(names, ", "), "version": e.Version, "status": e.Lifecycle["status"]}
			if e.ID == "orders" {
				plans[k] = doc{"revision": e.Metadata["revision"], "version": e.Version, "specifies": e.ID, "states": stages}
			}
		}
	}
	w.stateKeys = selectedKeys
	if invalid != nil {
		return nil, invalid
	}
	sort.Slice(w.Scopes, func(i, j int) bool {
		return w.Scopes[i].Platform+"/"+w.Scopes[i].Pin < w.Scopes[j].Platform+"/"+w.Scopes[j].Pin
	})
	w.Data["streams"] = streams
	w.Data["catalog"] = catalog
	w.Data["services"] = services
	w.Data["serviceDefinitions"] = defs
	w.Data["platforms"] = platforms
	w.Data["platformRecords"] = platformRecords
	contractStates := doc{}
	for ref, alias := range selectedKeys {
		record, state, _ := strings.Cut(ref, "#")
		components := doc{}
		for _, value := range list(selected[alias]["implementations"]) {
			r := obj(value)
			for _, subject := range refs(r["subjects"]) {
				k := localPart(subject)
				if _, exists := components[k]; exists {
					components[k] = ""
				} else {
					components[k] = r["id"]
				}
			}
		}
		contractStates[alias] = doc{"contract": record, "state": state, "components": components}
		if len(list(selected[alias]["platforms"])) == 0 && len(list(selected[alias]["applications"])) > 1 {
			for _, member := range refs(selected[alias]["applications"]) {
				app := get(member).ID
				parts := doc{}
				for _, row := range list(selected[alias]["implementations"]) {
					for _, subject := range refs(obj(row)["subjects"]) {
						if strings.HasPrefix(subject, "Application/"+app+"#") {
							parts[localPart(subject)] = obj(row)["id"]
						}
					}
				}
				contractStates[app+"/"+state] = doc{"contract": record, "state": state, "components": parts}
			}
		}
	}
	w.Data["contractStates"] = contractStates
	w.Data["snapshots"] = snapshots
	w.Data["scopes"] = w.Scopes
	w.Data["workflows"] = workflows
	w.Data["information"] = objects
	w.Data["activities"] = activities
	if err := w.resolveActivities(); err != nil {
		return nil, err
	}
	// An application snapshot can be selected by several platform revisions.
	// The compatibility view must never guess between divergent shared targets.
	shared := map[string]map[string]string{}
	representations := map[string]map[string][]doc{}
	for id, state := range selected {
		aliases := canvasEndpoints(state)
		for _, r := range list(state["implementations"]) {
			item := obj(r)
			key := str(item["id"])
			for _, rep := range list(state["representations"]) {
				b := obj(rep)
				if b["implementation"] != key {
					continue
				}
				info := get(b["object"]).alias()
				if representations[id] == nil {
					representations[id] = map[string][]doc{}
				}
				entry := doc{"id": b["id"], "role": b["role"], "implementation": cmp.Or(aliases[key], key), "name": item["name"], "blueprint": item["blueprint"], "configuration": b["configuration"]}
				if b["derivation"] != nil {
					entry["derivation"] = b["derivation"]
				}
				for _, edge := range list(state["bindings"]) {
					binding := obj(edge)
					if binding["from"] == key && binding["input"] == "replicationSource" {
						entry["replication"] = doc{"source": binding["to"], "mode": obj(binding["properties"])["mode"]}
					}
				}
				representations[id][info] = append(representations[id][info], entry)
				if len(list(state["platforms"])) > 0 {
					if item["externalRef"] != nil || b["role"] == "transport" {
						if shared[id] == nil {
							shared[id] = map[string]string{}
						}
						shared[id][info] = str(item["name"])
					}
					continue
				}
				activity := w.Activities[id]
				if activity == nil {
					continue
				}
				for i, x := range activity.Information {
					if x.ID == info && len(list(item["subjects"])) > 0 {
						activity.Information[i].Binding = localPart(list(item["subjects"])[0])
					}
				}
			}
		}
	}
	w.Data["sharedInformationBindings"] = shared
	w.Data["informationRepresentations"] = representations
	for id, a := range w.Activities {
		for i, x := range a.Information {
			if x.Binding != "" {
				continue
			}
			common := ""
			matched := false
			for _, s := range w.Scopes {
				for _, ref := range s.Members {
					if ref != id {
						continue
					}
					value := shared[s.Platform+"/"+s.Pin][x.ID]
					if matched && value != common {
						common = ""
					} else {
						common = value
					}
					matched = true
				}
			}
			a.Information[i].Binding = common
		}
	}
	return w, invalid
}

// Layout slots follow the selected interfaces, independently of local IDs.
func canvasEndpoints(state doc) map[string]string {
	aliases := map[string]string{}
	for _, v := range list(state["implementations"]) {
		if r := obj(v); r["externalRef"] != nil {
			aliases[str(r["id"])] = str(r["id"])
		}
	}
	for _, v := range list(state["bindings"]) {
		b := obj(v)
		from, to := str(b["from"]), str(b["to"])
		switch b["input"] {
		case "broker":
			if strings.HasPrefix(to, "Platform/") {
				aliases[from] = "msk"
				aliases[to] = "msk"
			}
		case "gateway":
			if strings.HasPrefix(to, "Platform/") {
				aliases[from] = "apigee"
			}
		case "cache":
			aliases[to] = "cache"
		}
	}
	return aliases
}
