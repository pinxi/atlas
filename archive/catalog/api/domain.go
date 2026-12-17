package main

import (
	"cmp"
	"fmt"
	"maps"
	"math"
	"reflect"
	"slices"
	"strings"
)

func object(v any) Doc { d, _ := v.(Doc); return d }
func list(v any) []any { a, _ := v.([]any); return a }
func str(v any) string { s, _ := v.(string); return s }

// Only containment and implementation references participate in expansion.
// Application traffic may flow in both directions without recursive evaluation.
func validate(c Catalog, id string) error {
	if c[id]["type"] == "Resource" {
		return validateResource(c, id)
	}
	seen := map[string]bool{}
	var visit func(string, string) error
	visit = func(key, path string) error {
		d := c[key]
		if d == nil {
			return fmt.Errorf("%s: unknown revision %q", path, key)
		}
		if active, ok := seen[key]; ok {
			if active {
				return fmt.Errorf("%s: containment cycle at %s", path, key)
			}
			return nil
		}
		seen[key] = true
		for _, e := range edges(c, key) {
			if e.Type == "consumes" || e.Type == "provides" || e.Type == "derivedFrom" || e.Type == "groupsApplication" || e.Type == "includesResource" {
				continue
			}
			p := path + "." + e.Label
			if err := visit(e.Target, p); err != nil {
				return err
			}
			want := map[string]string{"provisions": "Core", "configures": "Service", "specializes": "Blueprint", "pinsVariant": "Variant", "contains": "Subsystem", "requires": "Dependency"}[e.Type]
			if c[e.Target]["type"] != want {
				return fmt.Errorf("%s: expected %s, got %s", p, want, e.Target)
			}
		}
		seen[key] = false
		return nil
	}
	if err := visit(id, id); err != nil {
		return err
	}
	d := c[id]
	if str(d["logical"]) == "" || str(d["version"]) == "" || str(d["label"]) == "" || id != str(d["logical"])+"@"+str(d["version"]) || d["id"] != id {
		return fmt.Errorf("%s: require label and id = logical@version", id)
	}
	if prev, ok := d["derivedFrom"]; ok {
		base := c[str(prev)]
		if base == nil || prev == id || d["logical"] != base["logical"] || d["type"] != base["type"] {
			return fmt.Errorf("%s.derivedFrom: expected another revision of this identity", id)
		}
		lineage := map[string]bool{id: true}
		for key := str(prev); key != ""; key = str(c[key]["derivedFrom"]) {
			if lineage[key] {
				return fmt.Errorf("%s.derivedFrom: ancestry cycle at %s", id, key)
			}
			lineage[key] = true
		}
	}
	if err := designLinks(d["design"], id+".design", list(d["dependencies"])); err != nil {
		return err
	}
	for _, k := range []string{"inputs", "outputs", "components", "instances", "subsystems", "defaults"} {
		if v, ok := d[k]; ok && object(v) == nil {
			return fmt.Errorf("%s.%s: expected object", id, k)
		}
	}
	for _, k := range []string{"dependencies", "bindings", "references", "removeInputs", "removeOutputs", "removeComponents"} {
		if v, ok := d[k]; ok && list(v) == nil {
			return fmt.Errorf("%s.%s: expected array", id, k)
		}
	}
	switch d["type"] {
	case "Platform":
		return validatePlatform(c, id)
	case "Service", "Core", "Dependency":
		return nil
	case "Blueprint":
		if len(object(d["components"])) == 0 {
			return fmt.Errorf("%s.components: expected a service", id)
		}
	case "Variant":
		parent := c[str(d["parent"])]
		for _, k := range []string{"inputs", "outputs", "components"} {
			for _, key := range list(d["remove"+strings.ToUpper(k[:1])+k[1:]]) {
				if object(parent[k])[str(key)] == nil {
					return fmt.Errorf("%s.%s: cannot remove unknown key %v", id, k, key)
				}
			}
			for key := range object(d[k]) {
				if object(object(parent[k])[key])["fixed"] == true {
					return fmt.Errorf("%s.%s.%s: fixed", id, k, key)
				}
			}
		}
		for _, key := range list(d["removeInputs"]) {
			if object(object(parent["inputs"])[str(key)])["fixed"] == true {
				return fmt.Errorf("%s.inputs.%s: fixed", id, key)
			}
		}
	case "Subsystem", "Snapshot":
	default:
		return fmt.Errorf("%s.type: unknown type", id)
	}
	_, err := expand(c, id)
	return err
}

// Landing zone references in design settings must also appear in the
// dependency list so that they can be resolved and exported by graph walks.
func designLinks(value any, path string, refs []any) error {
	switch v := value.(type) {
	case string:
		if strings.HasPrefix(v, "landing/") && !slices.Contains(refs, any(v)) {
			return fmt.Errorf("%s: undeclared dependency %s", path, v)
		}
	case Doc:
		for k, x := range v {
			if err := designLinks(x, path+"."+k, refs); err != nil {
				return err
			}
		}
	case []any:
		for i, x := range v {
			if err := designLinks(x, fmt.Sprintf("%s[%d]", path, i), refs); err != nil {
				return err
			}
		}
	}
	return nil
}

func checkValue(field Doc, value any, path string) error {
	ok := false
	switch field["type"] {
	case "number", "integer":
		n, num := value.(float64)
		ok = num && (field["type"] == "number" || math.Trunc(n) == n)
		if min, b := field["min"].(float64); b && n < min {
			return fmt.Errorf("%s: below minimum %v", path, min)
		}
		if max, b := field["max"].(float64); b && n > max {
			return fmt.Errorf("%s: above maximum %v", path, max)
		}
	case "boolean":
		_, ok = value.(bool)
	case "array":
		ok = list(value) != nil
	case "object":
		ok = object(value) != nil
	default:
		_, ok = value.(string)
	}
	if !ok {
		return fmt.Errorf("%s: expected %v", path, field["type"])
	}
	if allowed := list(field["allowed"]); len(allowed) > 0 && !slices.ContainsFunc(allowed, func(v any) bool { return reflect.DeepEqual(v, value) }) {
		return fmt.Errorf("%s: choose one of %v", path, allowed)
	}
	return nil
}

func specialize(c Catalog, id string, overrides Doc, path string) (Doc, error) {
	d := c[id]
	if d == nil {
		return nil, fmt.Errorf("%s: unknown reference %s", path, id)
	}
	bp, v := d, Doc{}
	if d["type"] == "Variant" {
		v, bp = d, c[str(d["parent"])]
		if bp["type"] != "Blueprint" {
			return nil, fmt.Errorf("%s.parent: expected blueprint revision", path)
		}
	}
	out := Doc{"parent": bp["id"]}
	if v["id"] != nil {
		out["variant"] = id
	}
	deps := slices.Concat(list(bp["dependencies"]), list(v["dependencies"]))
	if deps == nil {
		deps = []any{}
	}
	out["dependencies"] = deps
	for _, key := range []string{"components", "inputs", "outputs"} {
		fields := Doc{}
		maps.Copy(fields, object(bp[key]))
		for _, k := range list(v["remove"+strings.ToUpper(key[:1])+key[1:]]) {
			delete(fields, str(k))
		}
		maps.Copy(fields, object(v[key]))
		out[key] = fields
		if key == "components" {
			for k, ref := range fields {
				if c[str(ref)]["type"] != "Service" {
					return nil, fmt.Errorf("%s.components.%s: missing service %v", path, k, ref)
				}
			}
			continue
		}
		for k, raw := range fields {
			p := path + "." + key + "." + k
			f := maps.Clone(object(raw))
			if k == "" || str(f["type"]) == "" {
				return nil, fmt.Errorf("%s.type: required", p)
			}
			for _, flag := range []string{"fixed", "required"} {
				if raw, present := f[flag]; present {
					if _, ok := raw.(bool); !ok {
						return nil, fmt.Errorf("%s.%s: expected boolean", p, flag)
					}
				}
			}
			for _, bound := range []string{"min", "max"} {
				if raw, present := f[bound]; present {
					if _, ok := raw.(float64); !ok {
						return nil, fmt.Errorf("%s.%s: expected number", p, bound)
					}
				}
			}
			if lo, ok := f["min"].(float64); ok {
				if hi, ok := f["max"].(float64); ok && hi < lo {
					return nil, fmt.Errorf("%s: inverted range", p)
				}
			}
			if raw, ok := f["allowed"]; ok && list(raw) == nil {
				return nil, fmt.Errorf("%s.allowed: expected array", p)
			}
			for _, value := range list(f["allowed"]) {
				if err := checkValue(f, value, p+".allowed"); err != nil {
					return nil, err
				}
			}
			if s, ok := f["service"]; ok && object(out["components"])[str(s)] == nil {
				return nil, fmt.Errorf("%s.service: unknown component %v", p, s)
			}
			fields[k] = f
			delete(f, "value")
			if key == "outputs" {
				f["value"] = "${" + path + "." + k + "}"
				continue
			}
			f["source"] = "unset"
			if val, ok := f["default"]; ok {
				if err := checkValue(f, val, p+".default"); err != nil {
					return nil, err
				}
				f["value"], f["source"] = val, "blueprint"
				if object(v["inputs"])[k] != nil {
					f["source"] = "variant"
				}
				if f["fixed"] == true {
					f["source"] = "fixed"
				}
			} else if f["fixed"] == true {
				return nil, fmt.Errorf("%s.default: fixed field needs a value", p)
			}
		}
	}
	inputs := object(out["inputs"])
	for _, layer := range []struct {
		name   string
		values Doc
	}{{"variant", object(v["defaults"])}, {"instance", overrides}} {
		for k, val := range layer.values {
			p := path + ".inputs." + k
			f := object(inputs[k])
			if f == nil {
				return nil, fmt.Errorf("%s: unknown input", p)
			}
			if f["fixed"] == true {
				return nil, fmt.Errorf("%s: fixed", p)
			}
			if err := checkValue(f, val, p); err != nil {
				return nil, err
			}
			f["value"], f["source"] = val, layer.name
			if layer.name == "variant" {
				f["variantDefault"] = val
			}
		}
	}
	var last float64
	hasLast := false
	for _, k := range []string{"min", "desired", "max"} {
		if n, ok := object(inputs[k])["value"].(float64); ok {
			if hasLast && n < last {
				return nil, fmt.Errorf("%s.inputs.%s: expected min <= desired <= max", path, k)
			}
			last, hasLast = n, true
		}
	}
	return out, nil
}

func expand(c Catalog, id string) (Doc, error) {
	d := c[id]
	if d == nil {
		return nil, fmt.Errorf("unknown revision %s", id)
	}
	switch d["type"] {
	case "Variant", "Blueprint":
		return specialize(c, id, nil, id)
	case "Subsystem", "Snapshot":
	default:
		return maps.Clone(d), nil
	}
	subs := object(d["subsystems"])
	if d["type"] == "Subsystem" {
		subs = Doc{"": id}
	}
	if len(subs) == 0 {
		return nil, fmt.Errorf("%s.subsystems: required", id)
	}
	all := Doc{}
	for group, ref := range subs {
		sub := c[str(ref)]
		instances := object(sub["instances"])
		if len(instances) == 0 || strings.Contains(group, ".") || (group == "" && d["type"] == "Snapshot") {
			return nil, fmt.Errorf("%s.subsystems.%s: require a named subsystem with instances", id, group)
		}
		for key, raw := range instances {
			name := key
			if group != "" {
				name = group + "." + key
			}
			inst := object(raw)
			variant := str(inst["variant"])
			if strings.Contains(key, ".") || key == "" || ((variant == "") == (str(inst["existing"]) == "")) {
				return nil, fmt.Errorf("%s.instances.%s: require a key and exactly one variant or existing component", id, name)
			}
			if _, ok := inst["inputs"]; ok && object(inst["inputs"]) == nil {
				return nil, fmt.Errorf("%s.instances.%s.inputs: expected object", id, name)
			}
			if variant != "" {
				if c[variant]["type"] != "Variant" {
					return nil, fmt.Errorf("%s.instances.%s.variant: expected exact variant %s", id, name, variant)
				}
				if pin, ok := inst["parent"]; ok && pin != c[variant]["parent"] {
					return nil, fmt.Errorf("%s.instances.%s.parent: variant parent mismatch", id, name)
				}
				item, err := specialize(c, variant, object(inst["inputs"]), name)
				if err != nil {
					return nil, err
				}
				all[name] = item
			} else {
				item := maps.Clone(inst)
				for _, k := range []string{"inputs", "outputs"} {
					fields := Doc{}
					for port, spec := range object(inst[k]) {
						f := maps.Clone(object(spec))
						if str(f["type"]) == "" {
							return nil, fmt.Errorf("%s.instances.%s.%s.%s.type: required", id, name, k, port)
						}
						if k == "outputs" {
							f["value"] = "${" + name + "." + port + "}"
						} else if val, ok := f["value"]; ok {
							if err := checkValue(f, val, name+".inputs."+port); err != nil {
								return nil, err
							}
							f["source"] = "instance"
						} else {
							f["source"] = "unset"
						}
						fields[port] = f
					}
					item[k] = fields
				}
				all[name] = item
			}
		}
	}
	for i, raw := range list(d["bindings"]) {
		b := object(raw)
		src, dst := object(all[str(b["source"])]), object(all[str(b["target"])])
		in := object(object(src["inputs"])[str(b["input"])])
		out := object(object(dst["outputs"])[str(b["output"])])
		p := fmt.Sprintf("%s.bindings[%d]", id, i)
		if in == nil || out == nil {
			return nil, fmt.Errorf("%s: unknown port %v.%v or %v.%v", p, b["source"], b["input"], b["target"], b["output"])
		}
		if in["type"] != out["type"] {
			return nil, fmt.Errorf("%s: port type mismatch %v vs %v", p, in["type"], out["type"])
		}
		if in["fixed"] == true || in["source"] == "instance" || in["source"] == "binding" {
			return nil, fmt.Errorf("%s: fixed or already assigned input %v.%v", p, b["source"], b["input"])
		}
		in["value"], in["source"] = out["value"], "binding"
	}
	if d["type"] == "Snapshot" {
		for name, item := range all {
			for key, spec := range object(object(item)["inputs"]) {
				f := object(spec)
				if f["required"] == true && f["value"] == nil {
					return nil, fmt.Errorf("%s.instances.%s.inputs.%s: required", id, name, key)
				}
			}
		}
	}
	return Doc{"instances": all, "bindings": list(d["bindings"]), "subsystems": subs}, nil
}

func edges(c Catalog, id string) []Edge {
	d := c[id]
	result := []Edge{}
	add := func(kind, label string, ref any) {
		target := str(ref)
		result = append(result, Edge{ID: fmt.Sprintf("%q/%s/%q/%q", id, kind, label, target), Type: kind, Label: label, Source: id, Target: target})
	}
	if d["derivedFrom"] != nil {
		add("derivedFrom", "Previous revision", d["derivedFrom"])
	}
	switch d["type"] {
	case "Platform":
		for k, raw := range object(d["nodes"]) {
			add("includesResource", str(object(raw)["label"]), id+"/"+k)
		}
		for rev, doc := range c {
			if doc["type"] == "Snapshot" && slices.Contains(list(d["applications"]), doc["logical"]) {
				add("groupsApplication", str(doc["logical"]), rev)
			}
		}
	case "Resource":
		pid := str(d["platform"])
		for _, raw := range list(c[pid]["flows"]) {
			f := object(raw)
			if f["source"] == d["key"] {
				add(str(f["kind"]), str(f["label"]), pid+"/"+str(f["target"]))
			}
		}
	case "Variant":
		add("specializes", "parent", d["parent"])
	case "Service":
		add("provisions", "core", d["core"])
	case "Subsystem":
		for k, item := range object(d["instances"]) {
			if v, ok := object(item)["variant"]; ok {
				add("pinsVariant", "instances."+k+".variant", v)
			}
		}
	case "Snapshot":
		subs := object(d["subsystems"])
		for k, ref := range subs {
			add("contains", "subsystems."+k, ref)
		}
		for _, raw := range list(d["bindings"]) {
			b := object(raw)
			group, _, _ := strings.Cut(str(b["target"]), ".")
			add("consumes", fmt.Sprintf("%v.%v ← %v.%v", b["source"], b["input"], b["target"], b["output"]), subs[group])
		}
	}
	for k, ref := range object(d["components"]) {
		add("configures", "components."+k, ref)
	}
	for k, port := range object(d["outputs"]) {
		service := str(object(port)["service"])
		if ref := object(d["components"])[service]; ref != nil {
			add("provides", "outputs."+k, ref)
		}
	}
	for i, ref := range list(d["dependencies"]) {
		add("requires", fmt.Sprintf("dependencies[%d]", i), ref)
	}
	slices.SortFunc(result, func(a, b Edge) int { return cmp.Compare(a.ID, b.ID) })
	return result
}
