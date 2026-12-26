package main

import (
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"
)

type productionPins map[string]doc

// Preserve stored history while upgrading the read shape of pre-rename pins.
func (pins *productionPins) UnmarshalJSON(data []byte) error {
	var values map[string]doc
	if err := json.Unmarshal(data, &values); err != nil {
		return err
	}
	for _, p := range values {
		if old, ok := p["realization"]; ok {
			if p["implementation"] != nil && p["implementation"] != old {
				return fmt.Errorf("conflicting implementation pins")
			}
			p["implementation"] = old
			delete(p, "realization")
		}
	}
	*pins = values
	return nil
}

func (pins productionPins) ordered() []doc {
	out := []doc{}
	for _, key := range slices.Sorted(maps.Keys(pins)) {
		out = append(out, pins[key])
	}
	return out
}

func applicationPins(c Catalog, s doc) ([]string, error) {
	apps, err := c.stateSubjects(s)
	return slices.DeleteFunc(slices.Sorted(maps.Values(apps)), func(k string) bool { return strings.HasPrefix(k, "Platform/") }), err
}

func statePins(c Catalog, e *Entity, s doc, stamp time.Time) (productionPins, error) {
	out := productionPins{}
	appPins, err := applicationPins(c, s)
	if err != nil {
		return nil, err
	}
	for _, v := range list(s["implementations"]) {
		r := obj(v)
		k := responsibility(r)
		if k == "" || out[k] != nil {
			return nil, fmt.Errorf("missing or duplicate responsibility %q", k)
		}
		id := str(r["id"])
		bp := c[str(r["blueprint"])]
		if bp == nil || (bp.Lifecycle["status"] != "Published" && bp.Lifecycle["status"] != "Existing") {
			return nil, fmt.Errorf("unpublished Blueprint for %s", k)
		}
		out[k] = doc{
			"responsibility": k, "contract": e.Key(), "state": s["id"], "implementation": id,
			"pin":       e.Key() + "#" + str(s["id"]) + "/" + id,
			"blueprint": r["blueprint"], "effectiveAt": stamp.UTC().Format(time.RFC3339Nano),
			"applications": appPins, "digest": specDigest(e),
		}
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("no responsibilities to promote")
	}
	return out, nil
}

// Resolve each binding through the currently selected responsibility. A
// partial state may explicitly replace an incoming edge from an external
// implementation, e.g. an unchanged API's database connection changes protocol.
func declaredProductionLinks(c Catalog, pins productionPins) []doc {
	links := map[string]doc{}
	for _, key := range slices.Sorted(maps.Keys(pins)) {
		p := pins[key]
		s := contractState(c[str(p["contract"])], str(p["state"]), "")
		ids := responsibilityMap(s)
		for _, group := range []string{"bindings", "connectivity"} {
			for _, v := range list(s[group]) {
				d := obj(v)
				if informationBinding(d) {
					continue
				}
				from, to := str(d["from"]), str(d["to"])
				fk, tk := ids[from], ids[to]
				external := fk == ""
				if external {
					fk = from
				}
				if tk == "" {
					tk = to
				}
				if (fk != key || external) && !(tk == key && external) {
					continue
				}
				idx := group + "/" + fk + "/" + tk + "/" + str(d["input"])
				current := links[idx]
				if current != nil && str(current["effectiveAt"]) > str(p["effectiveAt"]) {
					continue
				}
				edge := maps.Clone(d)
				edge["from"], edge["to"] = pins[fk]["pin"], pins[tk]["pin"]
				if strings.HasPrefix(tk, "Platform/") && pins[tk] != nil && group == "bindings" {
					provider := pins[tk]
					export, err := c.compareExport(s, d, str(provider["contract"])+"#"+str(provider["state"]))
					if err == nil {
						edge["output"] = export["output"]
					}
				}
				edge["type"], edge["origin"], edge["effectiveAt"] = group, p["pin"], p["effectiveAt"]
				links[idx] = edge
			}
		}
	}
	out := []doc{}
	for _, key := range slices.Sorted(maps.Keys(links)) {
		out = append(out, links[key])
	}
	return out
}

// Resolve endpoint defaults against the final selection, including retained
// consumers outside a partial Contract. Keep the authored links for freezing.
func productionLinks(c Catalog, pins productionPins) ([]doc, error) {
	state := doc{}
	byPin := map[string]doc{}
	for _, pin := range pins.ordered() {
		id := str(pin["pin"])
		byPin[id] = pin
		s := contractState(c[str(pin["contract"])], str(pin["state"]), "")
		for _, row := range list(s["implementations"]) {
			if obj(row)["id"] != pin["implementation"] {
				continue
			}
			r := maps.Clone(obj(row))
			r["id"] = id
			state["implementations"] = append(list(state["implementations"]), r)
		}
	}
	type pair struct{ from, to string }
	origins := map[pair]doc{}
	for _, edge := range declaredProductionLinks(c, pins) {
		kind := str(edge["type"])
		if kind == "connectivity" {
			origins[pair{str(edge["from"]), str(edge["to"])}] = maps.Clone(edge)
			delete(edge, "origin")
			delete(edge, "effectiveAt")
			delete(edge, "type")
		}
		state[kind] = append(list(state[kind]), edge)
	}
	// Use the same configured Blueprint interfaces as the effective state API.
	var links []doc
	if err := c.resolveStateInterfaces(state); err != nil {
		return nil, err
	}
	for _, v := range list(state["bindings"]) {
		links = append(links, obj(v))
	}
	for _, v := range list(state["connectivity"]) {
		edge := obj(v)
		src := byPin[str(edge["from"])]
		edge["type"], edge["connectivityOrigin"] = "connectivity", edge["origin"]
		edge["origin"], edge["effectiveAt"] = src["pin"], src["effectiveAt"]
		if old := origins[pair{str(edge["from"]), str(edge["to"])}]; old != nil {
			edge["origin"], edge["effectiveAt"] = old["origin"], old["effectiveAt"]
		}
		links = append(links, edge)
	}
	return links, nil
}

func (c Catalog) resolveStateInterfaces(state doc) error {
	for _, row := range list(state["implementations"]) {
		r := obj(row)
		key := str(r["blueprint"])
		bp, err := c.resolvePattern(key, map[string]bool{})
		if err != nil {
			return err
		}
		cfg, err := configured(key, bp.Specification, obj(r["configuration"]), nil, "", "")
		if err != nil {
			return err
		}
		r["interfaces"], err = c.resolveInterfaces(bp.Specification, cfg)
		if err != nil {
			return err
		}
	}
	if err := c.resolveProviders(state); err != nil {
		return err
	}
	return deriveConnections(state)
}

func validateUnion(c Catalog, merged productionPins, selected productionPins) ([]string, error) {
	apps := map[string]string{}
	affected := map[string]bool{}
	covered := map[[2]string]bool{}
	for _, key := range slices.Sorted(maps.Keys(merged)) {
		p := merged[key]
		e := c[str(p["contract"])]
		if e == nil || p["digest"] != specDigest(e) {
			return nil, fmt.Errorf("source definition changed for %s", key)
		}
		s := contractState(e, str(p["state"]), "")
		pins, err := applicationPins(c, s)
		if err != nil {
			return nil, err
		}
		for _, pin := range pins {
			app := c[pin]
			if app == nil {
				return nil, fmt.Errorf("unknown application %s", pin)
			}
			if prior := apps[app.ID]; prior != "" && pin != prior {
				return nil, fmt.Errorf("conflicting application revisions %s and %s", prior, pin)
			}
			apps[app.ID] = pin
		}
		for _, v := range list(s["implementations"]) {
			r := obj(v)
			if r["id"] != p["implementation"] {
				continue
			}
			for _, subject := range refs(r["subjects"]) {
				alignment := [2]string{subject, alignmentRole(r, subject)}
				if covered[alignment] {
					return nil, fmt.Errorf("overlapping unqualified responsibility %s", subject)
				}
				covered[alignment] = true
			}
		}
		ids := responsibilityMap(s)
		if ids[str(p["implementation"])] != key {
			return nil, fmt.Errorf("missing responsibility %s", key)
		}
		for _, kind := range []string{"bindings", "connectivity"} {
			for _, row := range list(s[kind]) {
				d := obj(row)
				if informationBinding(d) {
					continue
				}
				from, to := str(d["from"]), str(d["to"])
				fk, tk := ids[from], ids[to]
				if fk == "" {
					fk = from
				}
				if tk == "" {
					tk = to
				}
				if fk != key && !(tk == key && ids[from] == "") {
					continue
				}
				src, dst := merged[fk], merged[tk]
				if src == nil || dst == nil {
					return nil, fmt.Errorf("unresolved production endpoint %s → %s", fk, tk)
				}
				if selected[tk] != nil {
					affected[fk] = true
				}
				if kind == "bindings" && (src["contract"] != dst["contract"] || src["state"] != dst["state"]) {
					if strings.HasPrefix(tk, "Platform/") {
						if _, err := c.compareExport(s, d, str(dst["contract"])+"#"+str(dst["state"])); err != nil {
							return nil, err
						}
					} else if err := checkProductionPorts(c, src, dst, d); err != nil {
						return nil, err
					}
				}
			}
		}
	}
	_, err := productionLinks(c, merged)
	return slices.Sorted(maps.Keys(affected)), err
}

func checkProductionPorts(c Catalog, src, dst, d doc) error {
	source, err := c.effective(str(src["blueprint"]))
	if err != nil {
		return err
	}
	target, err := c.effective(str(dst["blueprint"]))
	if err != nil {
		return err
	}
	if err := checkPorts(source.Specification, str(d["input"]), target.Specification, str(d["output"])); err != nil {
		return fmt.Errorf("external %v → %v: %w", src["pin"], dst["pin"], err)
	}
	return nil
}

// Preserve all responsibilities outside a partial boundary. A change replacing
// part of a shared selection must explicitly account for its other subjects.
func previewProduction(c Catalog, e *Entity, s doc, active productionPins, stamp time.Time) (productionPins, doc, []string, error) {
	merged := maps.Clone(active)
	previous := doc{}
	if e.Lifecycle["status"] != "Published" || s["decision"] == "proposed" || s["decision"] == "rejected" || (s["role"] == "alternative" && s["decision"] != "selected") {
		return merged, previous, nil, fmt.Errorf("only approved architecture can be selected")
	}
	initial := s["role"] == "baseline"
	if !initial && e.Lifecycle["implementationStatus"] != "Accepted" {
		return merged, previous, nil, fmt.Errorf("accept the implementation before promotion")
	}
	if !initial {
		if err := transitionReadiness(c, e); err != nil {
			return merged, previous, nil, err
		}
		if issues := stateAcceptanceIssues(e, str(s["id"])); len(issues) > 0 {
			return merged, previous, nil, fmt.Errorf("acceptance incomplete: %s", strings.Join(issues, ", "))
		}
	}
	next, err := statePins(c, e, s, stamp)
	if err != nil {
		return merged, previous, nil, err
	}
	changed := false
	for k, p := range next {
		previous[k] = str(active[k]["pin"])
		if active[k] != nil && initial {
			return merged, previous, nil, fmt.Errorf("a baseline cannot supersede %s", k)
		}
		if previous[k] != p["pin"] {
			changed = true
		}
		merged[k] = p
	}
	if !changed {
		return merged, previous, nil, fmt.Errorf("already selected")
	}
	if !initial {
		retired := map[string]bool{}
		for _, m := range list(e.Specification["mappings"]) {
			d := obj(m)
			if d["disposition"] == "retire" {
				retired[str(d["subject"])] = true
			}
			if len(list(d["to"])) > 0 {
				for _, sub := range refs(d["from"]) {
					retired[sub] = true
				}
			}
		}
		baseline := contractState(e, "", "baseline")
		for _, v := range list(baseline["implementations"]) {
			k := responsibility(obj(v))
			if next[k] == nil && active[k] != nil {
				subjects := refs(obj(v)["subjects"])
				if len(subjects) == 0 || slices.ContainsFunc(subjects, func(sub string) bool { return !retired[sub] }) {
					return merged, previous, nil, fmt.Errorf("selection would leave an unaccounted responsibility %s", k)
				}
				previous[k] = active[k]["pin"]
				delete(merged, k)
			}
		}
	}
	affected, err := validateUnion(c, merged, next)
	if err == nil && e.Lifecycle["supersededBy"] != nil {
		err = fmt.Errorf("superseded Contract is read-only, see %s", e.Lifecycle["supersededBy"])
	}
	return merged, previous, affected, err
}

func acceptanceIssues(e *Entity) []string {
	return stateAcceptanceIssues(e, str(contractState(e, "", "target")["id"]))
}

func stateAcceptanceIssues(e *Entity, state string) []string {
	scope := acceptanceScope(e, state)
	digest := specDigest(e)
	issues := orphanIssues(e)
	for _, v := range list(e.Specification["requirements"]) {
		r := obj(v)
		subject := str(r["recoveryFor"])
		if subject == "" || !scope[str(r["id"])] {
			continue
		}
		if !slices.ContainsFunc(list(contractState(e, state, "")["implementations"]), func(x any) bool {
			impl := obj(x)
			return slices.Contains(refs(impl["subjects"]), subject) && (alignmentRole(impl, subject) == "recovery" || obj(impl["configuration"])["disasterRecovery"] == true)
		}) {
			issues = append(issues, "unresolved recovery for "+subject)
		}
	}
	for _, item := range []struct{ ledger, field, result, pass string }{
		{"evidence", "evidenceRequirements", "result", "Passed"},
		{"approvals", "approvalRequirements", "decision", "Approved"},
	} {
		decisions := map[string]string{}
		for _, v := range list(e.Governance[item.ledger]) {
			d := obj(v)
			if d["specificationDigest"] == digest && d["state"] == state {
				decisions[str(d["requirement"])] = str(d[item.result])
			}
		}
		for _, v := range list(e.Specification[item.field]) {
			id := str(obj(v)["id"])
			if !scope[id] {
				continue
			}
			if obj(v)["purpose"] == "Agreement" {
				for _, row := range list(e.Governance["approvals"]) {
					d := obj(row)
					if d["requirement"] == id && d["state"] == nil && d["specificationDigest"] == digest {
						decisions[id] = str(d["decision"])
					}
				}
			}
			if !strings.EqualFold(decisions[id], item.pass) {
				issues = append(issues, "missing "+item.pass+" for "+id)
			}
		}
	}
	return issues
}
