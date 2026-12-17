package main

import (
	"cmp"
	_ "embed"
	"encoding/json"
	"fmt"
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
	if status == "Draft" {
		status = "Proposed"
	}
	return doc{"owner": owner, "purpose": e.Metadata["purpose"], "guidance": e.Metadata["guidance"], "digest": specDigest(e), "reviews": e.Governance["reviews"], "lifecycle": status}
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
			resolved, err := c.resolve(e.Key())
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
				for _, res := range list(sel["resources"]) {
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
			if len(resources) == 0 && strings.HasPrefix(e.ID, "managed-") {
				continue
			}
			inputs := doc{}
			for f, v := range obj(iface["inputs"]) {
				if d := obj(v); d != nil {
					v = d["type"]
				}
				inputs[f] = v
			}
			bp := doc{"id": e.ID, "name": e.Name, "version": e.Version, "metadata": c.blueprintMetadata(e), "icon": e.Metadata["icon"], "family": arch["family"], "inputs": inputs, "outputs": obj(s["interfaces"])["outputs"], "services": resources, "definition": s, "effective": eff}
			if arch["ingress"] != nil {
				bp["ingress"] = arch["ingress"]
			}
			// The original inspector uses display names and typed input descriptions.
			display := doc{"name": e.Name, "version": e.Version, "consumable": s["abstract"] == false, "architecture": s["architecture"]}
			if parent := c[str(s["specializes"])]; parent != nil {
				display["specializes"] = parent.Name + "@" + parent.Version
			}
			if s["configuration"] != nil {
				display["configuration"] = s["configuration"]
			}
			typed := doc{}
			for field, val := range inputs {
				switch val.(type) {
				case string:
					typed[field] = doc{"type": val}
				case bool:
					typed[field] = doc{"type": "boolean", "fixed": true, "default": val}
				case float64:
					typed[field] = doc{"type": "number", "fixed": true, "default": val}
				}
			}
			display["interfaces"] = doc{"inputs": typed, "outputs": obj(s["interfaces"])["outputs"]}
			bp["record"] = e.Key()
			bp["display"] = display
			bp["origins"] = resolved.Origins
			catalog[k] = raw(bp)
			if k == "compute" {
				w.Data["defaults"] = eff["configuration"]
			}
		case "Platform":
			if e.Lifecycle["current"] != true {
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
			names := []string{}
			stages := doc{}
			for _, row := range list(s["states"]) {
				state := obj(row)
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
				// The original fixed diagrams use the proposal for S5 and the draft for p4.
				if e.Lifecycle["current"] != true && !(e.ID == "orders" && label == "S5" && e.Version == "1.1.0") && !(e.ID == "banking" && label == "p4" && e.Version == "1.1.0") {
					continue
				}
				if e.ID == "banking" && label == "p4" && e.Version == "1.0.0" {
					continue
				}
				if obj(state["boundary"])["coverage"] == "partial" {
					continue
				}
				id := e.ID + "/" + label
				selected[id] = state
				selectedKeys[e.Key()+"#"+label] = id
				items := map[string]doc{}
				for _, x := range list(state["realizations"]) {
					items[str(obj(x)["id"])] = obj(x)
				}
				subject := func(id any) string {
					refs := refs(items[str(id)]["subjects"])
					if len(refs) > 0 {
						return refs[0]
					}
					return ""
				}
				if len(list(state["platforms"])) > 0 {
					a := first(state["platforms"])
					platformRecords[id] = a.Key()
					p := scope{Platform: a.alias(), Pin: label, Members: map[string]string{}, Bindings: [][]string{}}
					for appID, pin := range obj(meta["members"]) {
						p.Members[appID] = appID + "/" + str(pin)
					}
					for _, x := range list(state["bindings"]) {
						b := obj(x)
						f := subject(b["from"])
						t := items[str(b["to"])]
						if f == "" || t["externalRef"] == nil || a.ID != "banking" {
							continue
						}
						appID, _, _ := strings.Cut(strings.TrimPrefix(f, "Application/"), "#")
						p.Bindings = append(p.Bindings, []string{appID, localPart(f), str(b["input"]), str(t["name"]), cmp.Or(str(obj(b["properties"])["consumerGroup"]), str(obj(b["properties"])["value"]))})
					}
					w.Scopes = append(w.Scopes, p)
					continue
				}
				if len(list(state["applications"])) != 1 {
					continue
				}
				a := first(state["applications"])
				groups := refs(w.Data["groups"])
				pins := make([]int, len(groups))
				definitions := doc{}
				parts := []doc{}
				links := [][]string{}
				direct := []declaration{}
				for _, x := range list(state["realizations"]) {
					r := obj(x)
					comp := localPart(subject(r["id"]))
					if comp == "" {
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
					if from == "" || to == "" {
						continue
					}
					link := []string{from, str(b["input"]), to, str(b["output"])}
					for _, y := range list(state["connectivity"]) {
						d := obj(y)
						if d["from"] != b["from"] || d["to"] != b["to"] {
							continue
						}
						text := strings.ToUpper(str(d["protocol"]))
						if text == "ORACLE" {
							text = "Oracle TCPS"
						}
						if port := number(d["port"]); port > 0 {
							if text == "HTTPS" {
								text += fmt.Sprintf(" · %.0f", port)
							} else {
								text += fmt.Sprintf(" %.0f · TLS", port)
							}
						}
						link = append(link, text)
						break
					}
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
					direct = append(direct, declaration{localPart(x["from"]), str(x["relationship"]), get(x["to"]).alias()})
				}
				activities[id] = raw(doc{"workflows": aliases(state["workflows"]), "direct": direct})
				snapshots[id] = raw(doc{"record": a.Key(), "name": a.Name, "owner": owner(a), "cap": first(a.Specification["provides"]).Name, "snapshot": label, "parts": parts, "links": links, "flow": meta["flow"]})
				var view app
				if err := json.Unmarshal(snapshots[id], &view); err != nil {
					return nil, err
				}
				w.Apps[id] = view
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
		for _, value := range list(selected[alias]["realizations"]) {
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
	for id, state := range selected {
		for _, r := range list(state["realizations"]) {
			item := obj(r)
			key := str(item["id"])
			if item["externalRef"] != nil && id == "banking/p3" {
				if entry := obj(obj(w.Data["items"])[key]); entry != nil {
					entry["name"] = item["name"]
					entry["yaml"] = render(item)
					entry["effectiveYaml"] = render(item)
				}
			}
			for _, rep := range list(state["representations"]) {
				b := obj(rep)
				if b["implementation"] != key {
					continue
				}
				info := get(b["object"]).alias()
				if len(list(state["platforms"])) > 0 {
					if item["externalRef"] != nil {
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
