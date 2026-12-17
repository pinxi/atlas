package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

// Stable base plans pin the original fixtures. A branch copies its parent's
// state map, never the latest role assignment or another branch's pins.
func (m *model) contract(c Catalog, id string) Doc {
	if p := m.plans[id]; p != nil {
		return p
	}
	d := c[id]
	app, v := str(d["logical"]), str(d["version"])
	states := Doc{}
	rev := "1"
	parent := ""
	// Pin only original fixture stages. Adding a later user snapshot with a
	// stage-like name must not change an earlier migration plan.
	baseStages := map[string][]string{
		"orders":  {"current", "hybrid", "target", "alternative"},
		"billing": {"hybrid"}, "transaction": {"current", "hybrid", "target"},
		"settlement": {"target"}, "operations": {"target"}, "regulatory": {"target"},
	}[app]
	if prev := str(d["derivedFrom"]); prev != "" && !slices.Contains(baseStages, v) {
		base := m.contract(c, prev)
		states = maps.Clone(object(base["states"]))
		parent = str(base["id"])
		rev = "1-" + v
	} else {
		for _, stage := range baseStages {
			if s := app + "@" + stage; c[s] != nil && c[s]["role"] == stage {
				states[stage] = s
			}
		}
		if states[v] != id {
			rev = "1-" + v
		}
	}
	states[v] = id
	logical := "contract/" + app
	key := logical + "@" + rev
	label := str(d["label"]) + " migration plan"
	if number := map[string]string{"transaction": "001", "settlement": "002", "operations": "003", "regulatory": "004"}[app]; number != "" {
		label = "MC-" + number + " · " + label
	}
	p := m.node(key, "Contract", label, rev)
	p["states"], p["application"] = states, "application/"+app
	m.plans[id] = p
	m.node(logical, "ContractIdentity", label, "")
	m.link(key, "REVISION_OF", logical, "")
	if parent != "" {
		m.link(key, "DERIVED_FROM", parent, "")
	}
	m.link(key, "SPECIFIES", "application/"+app, "")
	for role, pin := range states {
		sid := key + "/" + role
		m.node(sid, "State", strings.ToUpper(role[:1])+role[1:], rev)
		m.link(key, "COMPRISES", sid, role)
		m.link(sid, "SPECIFIES", str(pin), "Application snapshot")
	}
	return p
}
func (m *model) makePlans(c Catalog, ids []string) {
	for _, id := range ids {
		if c[id]["type"] == "Snapshot" {
			m.contract(c, id)
		}
	}
	for _, id := range ids {
		if c[id]["type"] != "Snapshot" {
			continue
		}
		m.contexts = append(m.contexts, m.view(c, id, ids))
	}
}

// A context is a precise set of edge IDs. Two states may contain both
// endpoints of a binding yet select different ports.
func (m *model) view(c Catalog, id string, ids []string) scope {
	d := c[id]
	app := str(d["logical"])
	p := ""
	for _, key := range ids {
		if c[key]["type"] == "Platform" && slices.Contains(list(c[key]["applications"]), any(app)) {
			p = key
			break
		}
	}
	root := "application/" + app
	label := str(d["label"])
	if p != "" {
		label = str(c[p]["label"])
	}
	if app != "orders" && app != "transaction" && p != "" {
		label += " · " + str(d["label"])
	}
	label += " · " + strings.ToUpper(str(d["version"])[:1]) + str(d["version"])[1:]
	in := map[string]bool{}
	links := map[string]bool{}
	include := func(key string) {
		if key != "" {
			in[key] = true
		}
	}
	add := func(a, k, b, l string) string {
		if a == "" || b == "" {
			return ""
		}
		include(a)
		include(b)
		edge := m.link(a, k, b, l)
		links[edge] = true
		return edge
	}
	snap := "platform-snapshot/" + id
	m.node(snap, "PlatformSnapshot", label, str(d["version"]))
	pins := []string{id}
	for _, raw := range list(c[p]["applications"]) {
		peer := str(raw)
		if peer == app {
			continue
		}
		v := map[string]string{"billing": "hybrid", "orders": "target", "transaction": "target", "operations": "target", "settlement": "target", "regulatory": "target"}[peer]
		if other := peer + "@" + v; v != "" && c[other] != nil {
			pins = append(pins, other)
		}
	}
	include(p)
	components := map[string]string{}
	for _, pin := range pins {
		plan := m.plans[pin]
		s := c[pin]
		a := str(s["logical"])
		include(str(plan["id"]))
		include(str(plan["id"]) + "/" + str(s["version"]))
		include("application/" + a)
		add(snap, "INCLUDES", pin, "Pinned application")
		for group, ref := range object(s["subsystems"]) {
			sub := str(ref)
			include(sub)
			include("identity/Subsystem/" + str(c[sub]["logical"]))
			for key := range object(c[sub]["instances"]) {
				comp := sub + "#" + key
				include(comp)
				components[a+"."+group+"."+key] = comp
			}
		}
		for _, raw := range list(s["bindings"]) {
			b := object(raw)
			src, dest := components[a+"."+str(b["source"])], components[a+"."+str(b["target"])]
			link := add(src, "BINDS_TO", dest, str(b["input"])+" → "+str(b["output"]))
			if link != "" {
				m.props[link] = maps.Clone(b)
			}
		}
	}
	// Only the curated target design has the pinned AWS network diagram.
	if slices.Contains(pins, "orders@target") || slices.Contains(pins, "transaction@target") {
		for k, raw := range object(c[p]["nodes"]) {
			if ref := str(object(raw)["snapshot"]); ref != "" && !slices.Contains(pins, ref) {
				continue
			}
			add(snap, "INCLUDES", p+"/"+k, "Network design")
		}
	}
	if p != "" && str(c[p]["unit"]) != "" {
		u := str(c[p]["unit"])
		m.node("unit/"+u, "BusinessUnit", u, "")
		add("unit/"+u, "OWNS", p, "")
	}
	business := func(logical, name, work string, steps [][2]string) {
		cap := "business/" + logical
		flow := "workflow/" + logical
		m.node(cap, "BusinessCapability", name, "")
		m.node(flow, "Workflow", work, "")
		add("application/"+logical, "PROVIDES", cap, "")
		for i, step := range steps {
			comp := components[logical+"."+step[0]]
			if comp == "" {
				continue
			}
			key := fmt.Sprintf("%s/%d", flow, i+1)
			m.node(key, "WorkflowStep", step[1], "")["order"] = i + 1
			add(flow, "COMPRISES", key, fmt.Sprint(i+1))
			add(comp, "PERFORMS", key, "")
			add(key, "REQUIRES", cap, "")
		}
	}
	info := func(name, logical, version, category string) string {
		base := "information/" + logical
		key := base + "@" + version
		n := m.node(key, "InformationObject", name, version)
		n["classification"] = category
		m.node(base, "Identity", name, "")
		add(key, "REVISION_OF", base, "")
		return key
	}
	exchange := func(parent, name, key, v, category, producer, consumer, target, iface string) {
		if producer == "" {
			return
		}
		obj := info(name, key, v, category)
		add(parent, "INCLUDES", obj, category)
		add(producer, "PRODUCES", obj, "")
		add(consumer, "CONSUMES", obj, "")
		add(obj, "BINDS_TO", target, iface)
	}
	if api := components["orders.app.api"]; api != "" {
		business("orders", "Order Processing", "Place Order", [][2]string{{"app.web", "Submit order"}, {"app.api", "Validate order"}, {"app.api", "Persist order"}})
		order := info("Order", "order", "1.0.0", "Business Entity")
		web, batch, db, bucket := components["orders.app.web"], components["orders.batch.batch"], components["orders.data.db"], components["orders.storage.bucket"]
		if db == "" {
			db = components["orders.data.oracle"]
		}
		exchange(order, "Submit Order", "submit-order", "1.2.0", "Request", web, api, api, "API endpoint")
		exchange(order, "Order Record", "order-record", "3.1.0", "Record", api, batch, db, "Persistence")
		if bucket != "" {
			exchange(order, "Order Summary", "order-summary", "2.2.0", "Report", batch, "", bucket, "reports/")
			exchange(order, "Order Export", "order-export", "1.4.0", "Dataset", api, "", bucket, "exports/")
		}
		if db != "" && components["orders.data.db"] != "" {
			for _, pin := range pins {
				if c[pin]["logical"] != "orders" {
					continue
				}
				for _, raw := range list(c[pin]["bindings"]) {
					b := object(raw)
					if b["target"] != "data.db" {
						continue
					}
					src := components["orders."+str(b["source"])]
					port := str(b["output"])
					e := add(src, "CONNECTS_TO", db, "TCP 5432 · "+str(b["transport"])+" · "+port)
					m.props[e] = Doc{"transport": "TCP", "port": 5432, "encryption": b["transport"], "endpoint": port}
				}
			}
		}
		if p != "" {
			m.node("unit/commerce", "BusinessUnit", "Commerce", "")
			add("unit/commerce", "OWNS", p, "")
		}
	}
	if components["billing.app.api"] != "" {
		business("billing", "Payment Processing", "Process payment", [][2]string{{"app.api", "Request payment"}})
		invoice := info("Billing", "billing", "1.0.0", "Business Entity")
		exchange(invoice, "Invoice", "invoice", "1.0.0", "Document", components["billing.app.api"], "", components["billing.storage.bucket"], "invoices/")
	}
	if api := components["transaction.app.api"]; api != "" {
		business("transaction", "Transaction Processing", "Process transaction", [][2]string{{"app.api", "Validate transaction"}, {"app.api", "Persist transaction"}, {"app.publisher", "Publish transaction"}})
		for _, spec := range [][3]string{{"settlement", "Settlement Processing", "app.worker"}, {"operations", "Customer Lookup", "app.api"}, {"regulatory", "Regulatory Reporting", "app.worker"}} {
			if components[spec[0]+"."+spec[2]] != "" {
				business(spec[0], spec[1], spec[1], [][2]string{{spec[2], spec[1]}})
			}
		}
		bank := info("Transaction", "transaction", "1.0.0", "Business Entity")
		pub := components["transaction.app.publisher"]
		exchange(bank, "Transaction Record", "transaction-record", "1.0.0", "Record", api, pub, components["transaction.data.db"], "Persistence")
		exchange(bank, "Transaction Completed", "transaction-completed", "2.0.0", "Event", pub, components["settlement.app.worker"], "banking/msk@1.0.0", "transactions")
		for _, pair := range [][2]string{{api, "apigee"}, {pub, "msk"}, {components["settlement.app.worker"], "msk"}, {components["operations.app.api"], "cache"}, {components["regulatory.app.worker"], "cache"}} {
			if pair[0] != "" && c["banking/"+pair[1]+"@1.0.0"] != nil {
				add(pair[0], "REQUIRES", "banking/"+pair[1]+"@1.0.0", "Shared resource")
			}
		}
	}
	// Follow only exact definition pins. Never walk membership to other
	// snapshots, historical predecessors or sibling state bindings.
	for changed := true; changed; {
		changed = false
		for eid, e := range m.links {
			if in[e.Source] && (m.usage[eid] || e.Type == "IMPLEMENTS" || e.Type == "PROVIDES" || e.Type == "REVISION_OF") {
				if !in[e.Target] {
					include(e.Target)
					changed = true
				}
				links[eid] = true
			}
		}
	}
	for key := range in {
		if c[key]["type"] == "Dependency" && strings.HasPrefix(key, "banking/") {
			add(snap, "INCLUDES", key, "Shared resource")
		}
	}
	for eid, e := range m.links {
		if e.Type == "OWNS" && in[e.Target] {
			include(e.Source)
		}
		if !in[e.Source] || !in[e.Target] {
			continue
		}
		if e.Type == "OWNS" || e.Type == "SPECIFIES" || e.Type == "COMPRISES" || e.Source == p || c[e.Source]["type"] == "Resource" {
			links[eid] = true
		}
	}
	return scope{id, label, root, slices.Sorted(maps.Keys(in)), slices.Sorted(maps.Keys(links))}
}
func (m *model) plan(id string) (Doc, error) {
	for _, s := range m.contexts {
		if s.ID != id {
			continue
		}
		nodes := []Doc{}
		links := []Edge{}
		for _, k := range s.Nodes {
			nodes = append(nodes, m.nodes[k])
		}
		for _, k := range s.Edges {
			links = append(links, m.links[k])
		}
		return Doc{"contract": m.plans[id], "nodes": nodes, "edges": links}, nil
	}
	return nil, fmt.Errorf("unknown application snapshot %s", id)
}

// Walk effective pins, not all services listed on a base definition. Return
// the exact component and business path through the selected snapshot.
func (m *model) impact(c Catalog, id, context string) (Doc, error) {
	var view *scope
	for i, s := range m.contexts {
		if s.ID == context {
			view = &m.contexts[i]
			break
		}
	}
	if view == nil {
		return nil, fmt.Errorf("unknown context %s", context)
	}
	paths := [][]string{}
	seen := map[string]bool{}
	for _, sid := range view.Nodes {
		if c[sid]["type"] != "Snapshot" {
			continue
		}
		ex, err := expand(c, sid)
		if err != nil {
			return nil, err
		}
		app := "application/" + str(c[sid]["logical"])
		for _, name := range slices.Sorted(maps.Keys(object(ex["instances"]))) {
			group, key, _ := strings.Cut(name, ".")
			sub := str(object(c[sid]["subsystems"])[group])
			comp := sub + "#" + key
			variant := str(object(object(c[sub]["instances"])[key])["variant"])
			parent := str(c[variant]["parent"])
			end := []string{comp, sub, sid}
			// Follow the state and its owning contract back to the application.
			plan := str(m.plans[sid]["id"])
			end = append(end, plan+"/"+str(c[sid]["version"]), plan, app)
			if m.nodes["business/"+str(c[sid]["logical"])] != nil {
				end = append(end, "business/"+str(c[sid]["logical"]))
			}
			emit := func(path []string) {
				at := slices.Index(path, id)
				if at < 0 || at == len(path)-1 {
					return
				}
				p := path[at:]
				k := strings.Join(p, "\x00")
				if !seen[k] {
					seen[k] = true
					paths = append(paths, p)
				}
			}
			emit(end)
			for _, eid := range view.Edges {
				e := m.links[eid]
				if e.Source == comp && (e.Type == "CONSUMES" || e.Type == "REQUIRES") && e.Target == id {
					emit(append([]string{id}, end...))
				}
			}
			if variant == "" {
				continue
			}
			emit(append([]string{parent, variant}, end...))
			services := object(object(object(ex["instances"])[name])["components"])
			for _, k := range slices.Sorted(maps.Keys(services)) {
				service := str(services[k])
				core := str(c[service]["core"])
				path := []string{core, service}
				if str(object(c[variant]["components"])[k]) != service {
					path = append(path, parent)
				}
				path = append(append(path, variant), end...)
				emit(path)
				if c[core]["logical"] == "terraform/asg" {
					emit(append([]string{"product/asg"}, path...))
				}
			}
		}
	}
	return Doc{"paths": paths[:min(len(paths), 200)], "truncated": len(paths) > 200}, nil
}
