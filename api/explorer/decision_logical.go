package main

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
)

// Identity belongs to the relationship. Access and selected capabilities can
// change without replacing either endpoint.
func relationID(root, field string, v any) string {
	d := obj(v)
	if d == nil {
		id := decisionRef(root, v)
		switch field {
		case "manages":
			id += "|authoritative"
		case "requires", "produces", "consumes":
			id += "|"
		}
		return id
	}
	switch field {
	case "provides":
		if d["capability"] != nil {
			return str(d["capability"])
		}
	case "performs":
		return str(d["capability"])
	case "manages":
		role := str(d["role"])
		if role == "" {
			role = "authoritative"
		}
		return str(d["information"]) + "|" + role
	case "produces", "consumes":
		return str(d["information"]) + "|" + decisionRef(root, d["via"])
	case "requires":
		return decisionRef(root, v) + "|" + str(d["requirement"])
	}
	return decisionRef(root, v)
}
func indexedRelations(root, field string, values any) map[string]any {
	out := map[string]any{}
	for _, v := range list(values) {
		id := relationID(root, field, v)

		out[id] = v
	}
	return out
}

func logicalChanges(base, live, next architecture, c doc) ([]doc, []string) {
	s := obj(c["specification"])
	target := obj(s["target"])
	patch := obj(target["logical"])
	var changes []doc
	var issues []string
	for _, key := range slices.Sorted(maps.Keys(patch)) {
		root, id, component := strings.Cut(key, "#")
		record := next.Records[root]
		if !decisionScope(s, key) || record == nil || (record["kind"] != "Platform" && record["kind"] != "Application") || component && !groupPattern.MatchString(id) {
			issues = append(issues, "unknown subject or outside agreement scope: "+key)
			continue
		}
		old, now := base.logical(key), live.logical(key)
		conflict := func(field string) { issues = append(issues, fmt.Sprintf("concurrent change to %s %s", key, field)) }
		for _, field := range []string{"performs", "produces", "consumes", "manages", "requires", "provides", "includes"} {
			for ref := range indexedRelations(root, field, now[field]) {
				k := "logical:" + key + ":" + field + ":" + ref
				if next.Origins[k] == "" {
					next.Origins[k] = live.Origins["logical:"+key]
				}
			}
		}
		val := deepDecision(now)
		fields := obj(patch[key])
		if fields["remove"] == true {
			if !component || old == nil || len(fields) != 1 {
				issues = append(issues, "invalid retirement "+key)
				continue
			}
			if !reflect.DeepEqual(old, now) {
				conflict("retirement")
				continue
			}
			val = nil
		} else {
			if (old == nil) != (now == nil) {
				conflict("component")
				continue
			}
			if val == nil {
				val = doc{}
			}
			for _, field := range slices.Sorted(maps.Keys(fields)) {
				value := fields[field]
				if component && (field == "name" || field == "description" || field == "subsystem") && str(value) != "" {
					if now[field] != old[field] && now[field] != value {
						conflict(field)
						continue
					}
					val[field] = value
					continue
				}
				if field == "inputs" || field == "outputs" {
					if obj(value) == nil {
						issues = append(issues, "invalid "+key+"."+field)
						continue
					}
					section := obj(val[field])
					if section == nil {
						section = doc{}
					}
					for sub, items := range obj(value) {
						if sub != "requirements" && (field != "inputs" || sub != "capabilities") || list(items) == nil {
							issues = append(issues, "invalid "+key+"."+field+"."+sub)
							continue
						}
						updated, err := mergeTerms(obj(old[field])[sub], section[sub], items)
						if err != nil {
							issues = append(issues, key+" "+err.Error())
							continue
						}
						if len(updated) == 0 {
							delete(section, sub)
						} else {
							section[sub] = updated
						}
					}
					if len(section) == 0 {
						delete(val, field)
					} else {
						val[field] = section
					}
					continue
				}
				allowed := component && slices.Contains([]string{"requires", "manages", "produces", "consumes", "performs", "provides"}, field) || !component && record["kind"] == "Platform" && field == "includes"
				if !allowed || len(list(value)) == 0 {
					issues = append(issues, "invalid logical change "+key+"."+field)
					continue
				}
				prev, cur := indexedRelations(root, field, old[field]), indexedRelations(root, field, val[field])
				delta := indexedRelations(root, field, value)
				if len(delta) != len(list(value)) {
					issues = append(issues, "duplicate relationship on "+key)
				}
				for _, ref := range slices.Sorted(maps.Keys(delta)) {
					v := delta[ref]
					if strings.HasPrefix(ref, "|") || ref == "" {
						issues = append(issues, "missing reference "+field)
						continue
					}
					if obj(v)["remove"] == true {
						if prev[ref] == nil {
							issues = append(issues, "cannot remove missing "+ref)
							continue
						}
						v = nil
					}
					if reflect.DeepEqual(v, prev[ref]) {
						continue
					}
					if !reflect.DeepEqual(prev[ref], cur[ref]) && !reflect.DeepEqual(v, cur[ref]) {
						conflict(field + ":" + ref)
						continue
					}
					if v == nil {
						delete(cur, ref)
					} else {
						cur[ref] = v
					}
					next.Origins["logical:"+key+":"+field+":"+ref] = agreementID(c)
				}
				items := []any{}
				for _, ref := range slices.Sorted(maps.Keys(cur)) {
					items = append(items, cur[ref])
				}
				if len(items) == 0 {
					delete(val, field)
				} else {
					val[field] = items
				}
			}
			if component && str(val["name"]) == "" {
				issues = append(issues, "missing Component name "+key)
			}
		}
		if reflect.DeepEqual(now, val) {
			continue
		}
		spec := obj(record["specification"])
		if component {
			if obj(spec["components"]) == nil {
				spec["components"] = doc{}
			}
			if val == nil {
				delete(obj(spec["components"]), id)
			} else {
				if now == nil {
					next.Origins["logical:"+root+":components:"+id] = agreementID(c)
					if next.Origins["logical:"+root] == "" {
						next.Origins["logical:"+root] = agreementID(c)
					}
				}
				obj(spec["components"])[id] = val
			}
		} else {
			record["specification"] = val
		}
		next.Origins["logical:"+key] = agreementID(c)
		changes = append(changes, doc{"section": "logical", "key": key, "before": now, "after": val})
	}
	return changes, issues
}

func blueprintSpec(a architecture, key string) (doc, error) {
	return resolveBlueprint(a, key, nil)
}
func decisionPattern(a architecture, key string) doc {
	seen := map[string]bool{}
	for key != "" && !seen[key] {
		seen[key] = true
		v := a.Implementations[key]
		if bp := str(v["blueprint"]); bp != "" {
			spec, _ := blueprintSpec(a, bp)
			return spec
		}
		key = str(v["provider"])
	}
	return nil
}

func mergeTerms(base, live, delta any) ([]any, error) {
	index := func(v any) map[string]any {
		m := map[string]any{}
		for _, item := range list(v) {
			key := str(item)
			for _, f := range []string{"id", "policy", "capability", "target"} {
				if key == "" {
					key = str(obj(item)[f])
				}
			}
			m[key] = item
		}
		return m
	}
	before, cur, writes := index(base), index(live), index(delta)
	if len(writes) != len(list(delta)) || writes[""] != nil {
		return nil, fmt.Errorf("invalid or repeated term")
	}
	for id, v := range writes {
		if obj(v)["remove"] == true {
			if before[id] == nil {
				return nil, fmt.Errorf("cannot remove missing term %s", id)
			}
			v = nil
		}
		if !reflect.DeepEqual(before[id], cur[id]) && !reflect.DeepEqual(cur[id], v) {
			return nil, fmt.Errorf("concurrent change to %s", id)
		}
		if v == nil {
			delete(cur, id)
		} else {
			cur[id] = v
		}
	}
	var terms []any
	for _, id := range slices.Sorted(maps.Keys(cur)) {
		terms = append(terms, cur[id])
	}
	return terms, nil
}
