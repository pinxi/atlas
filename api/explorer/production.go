package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"
)

type productionPins map[string]doc

func (pins productionPins) ordered() []doc {
	out := []doc{}
	for _, key := range slices.Sorted(maps.Keys(pins)) {
		out = append(out, pins[key])
	}
	return out
}

func applicationPins(c Catalog, s doc) ([]string, error) {
	apps, err := c.stateSubjects(s)
	return slices.Sorted(maps.Values(apps)), err
}

func statePins(c Catalog, e *Entity, s doc, stamp time.Time) (productionPins, error) {
	out := productionPins{}
	appPins, err := applicationPins(c, s)
	if err != nil {
		return nil, err
	}
	for _, v := range list(s["realizations"]) {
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
			"responsibility": k, "contract": e.Key(), "state": s["id"], "realization": id,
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
func productionLinks(c Catalog, pins productionPins) []doc {
	links := map[string]doc{}
	for _, key := range slices.Sorted(maps.Keys(pins)) {
		p := pins[key]
		s := contractState(c[str(p["contract"])], str(p["state"]), "")
		ids := responsibilityMap(s)
		for _, group := range []string{"bindings", "connectivity"} {
			for _, v := range list(s[group]) {
				d := obj(v)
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

func validateUnion(c Catalog, merged productionPins, selected productionPins) ([]string, error) {
	apps := map[string]string{}
	affected := map[string]bool{}
	implicit := map[string]bool{}
	covered := map[string]bool{}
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
		for _, v := range list(s["realizations"]) {
			r := obj(v)
			if r["id"] != p["realization"] {
				continue
			}
			for _, subject := range refs(r["subjects"]) {
				if implicit[subject] || (covered[subject] && str(r["responsibility"]) == "") {
					return nil, fmt.Errorf("overlapping unqualified responsibility %s", subject)
				}
				covered[subject] = true
				implicit[subject] = str(r["responsibility"]) == ""
			}
		}
		ids := responsibilityMap(s)
		if ids[str(p["realization"])] != key {
			return nil, fmt.Errorf("missing responsibility %s", key)
		}
		for _, kind := range []string{"bindings", "connectivity"} {
			for _, row := range list(s[kind]) {
				d := obj(row)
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
					if err := checkProductionPorts(c, src, dst, d); err != nil {
						return nil, err
					}
				}
			}
		}
	}
	return slices.Sorted(maps.Keys(affected)), nil
}

func checkProductionPorts(c Catalog, src, dst, d doc) error {
	source, err := c.resolve(str(src["blueprint"]))
	if err != nil {
		return err
	}
	target, err := c.resolve(str(dst["blueprint"]))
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
		if issues := acceptanceIssues(e); len(issues) > 0 {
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
		for _, v := range list(baseline["realizations"]) {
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
	return merged, previous, affected, err
}

func acceptanceIssues(e *Entity) []string {
	issues := []string{}
	for _, item := range []struct{ ledger, field, result, pass string }{
		{"evidence", "evidenceRequirements", "result", "Passed"},
		{"approvals", "approvalRequirements", "decision", "Approved"},
	} {
		decisions := map[string]string{}
		for _, v := range list(e.Governance[item.ledger]) {
			d := obj(v)
			if d["specificationDigest"] == specDigest(e) {
				decisions[str(d["requirement"])] = str(d[item.result])
			}
		}
		for _, v := range list(e.Specification[item.field]) {
			id := str(obj(v)["id"])
			if !strings.EqualFold(decisions[id], item.pass) {
				issues = append(issues, "missing "+item.pass+" for "+id)
			}
		}
	}
	return issues
}
