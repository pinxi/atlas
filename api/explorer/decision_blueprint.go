package main

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
)

// Validate a specialization's defaults and a Contract's choices against the
// same configuration limits. An omitted allow-list differs from an empty one.
func validateBlueprintValue(spec doc, name string, value any) error {
	opt := obj(obj(spec["configuration"])[name])
	if opt == nil {
		return fmt.Errorf("unknown configuration %s", name)
	}
	constraints := obj(spec["constraints"])
	if !reflect.DeepEqual(value, opt["default"]) {
		if opt["fixed"] == true || slices.Contains(refs(constraints["fixed"]), name) {
			return fmt.Errorf("%s is fixed", name)
		}
		if permitted, ok := constraints["overrides"]; ok && !slices.Contains(refs(permitted), name) {
			return fmt.Errorf("%s cannot be overridden", name)
		}
	}
	if options := list(opt["options"]); options != nil && !containsValue(options, value) {
		return fmt.Errorf("unsupported %s", name)
	}
	if def := opt["default"]; def != nil && reflect.TypeOf(def) != reflect.TypeOf(value) {
		return fmt.Errorf("invalid type for %s", name)
	}
	for _, bounds := range []doc{opt, obj(obj(constraints["validation"])[name])} {
		if bounds["minimum"] != nil || bounds["maximum"] != nil {
			n, ok := value.(float64)
			if !ok || bounds["minimum"] != nil && n < number(bounds["minimum"]) || bounds["maximum"] != nil && n > number(bounds["maximum"]) {
				return fmt.Errorf("%s outside allowed range", name)
			}
		}
	}
	return nil
}

func containsValue(values []any, v any) bool {
	return slices.ContainsFunc(values, func(item any) bool { return reflect.DeepEqual(item, v) })
}

// Refine one definition without allowing a variant to drop inherited terms.
// Copy only maps and lists that change so resolution never edits a record.
func refineBlueprint(base, child doc, section string) (doc, error) {
	out := maps.Clone(base)
	if out == nil {
		out = doc{}
	}
	for field, value := range child {
		old := base[field]
		if old != nil && reflect.TypeOf(old) != reflect.TypeOf(value) {
			return nil, fmt.Errorf("invalid override of %s", field)
		}
		switch {
		case section == "requires" && old != nil && obj(old)["optional"] != true && obj(value)["optional"] == true:
			return nil, fmt.Errorf("cannot weaken required input %s", field)
		case section == "configuration" && obj(value) == nil:
			return nil, fmt.Errorf("invalid configuration %s", field)
		case section == "" && field == "internalFulfillment":
			return nil, fmt.Errorf("internal fulfillment is derived")
		case obj(value) != nil:
			merged, err := refineBlueprint(obj(old), obj(value), field)
			if err != nil {
				return nil, err
			}
			value = merged
		case field == "overrides" || field == "options":
			if list(value) == nil {
				return nil, fmt.Errorf("invalid %s", field)
			}
			for _, option := range list(value) {
				if old != nil && !containsValue(list(old), option) {
					return nil, fmt.Errorf("cannot widen %s with %v", field, option)
				}
			}
		case list(old) != nil:
			items := slices.Clone(list(old))
			for _, item := range list(value) {
				if !containsValue(items, item) {
					items = append(items, item)
				}
			}
			value = items
		case old != nil && (field == "minimum" && number(value) < number(old) || field == "maximum" && number(value) > number(old) ||
			(field == "fixed" || field == "required") && old == true && value != true ||
			field == "access" && !reflect.DeepEqual(old, value)):
			return nil, fmt.Errorf("cannot weaken %s", field)
		}
		out[field] = value
	}
	return out, nil
}

func inheritBlueprint(a architecture, key string, path []string) (doc, error) {
	spec := a.logical(key)
	if slices.Contains(path, key) || spec == nil || !strings.HasPrefix(key, "Blueprint/") || strings.Count(key, "/") != 2 {
		return nil, fmt.Errorf("unknown, unpinned or cyclic Blueprint %s", key)
	}
	var base doc
	if parent, ok := spec["specializes"]; ok {
		var err error
		base, err = inheritBlueprint(a, str(parent), append(path, key))
		if err != nil {
			return nil, err
		}
		delete(base, "metadata")
		delete(base, "lifecycle")
		for name, opt := range obj(spec["configuration"]) {
			if value, changed := obj(opt)["default"]; changed && obj(base["configuration"])[name] != nil {
				if err := validateBlueprintValue(base, name, value); err != nil {
					return nil, err
				}
			}
		}
	}
	out, err := refineBlueprint(base, spec, "")
	if err != nil {
		return nil, err
	}
	for name, opt := range obj(out["configuration"]) {
		if value, ok := obj(opt)["default"]; ok {
			if err := validateBlueprintValue(out, name, value); err != nil {
				return nil, err
			}
		}
	}
	return out, nil
}

func resolveBlueprint(a architecture, key string, path []string) (doc, error) {
	// Resolve composition once after inheritance. A variant can introduce
	// another possible provider for an input previously met by one part.
	out, err := inheritBlueprint(a, key, path)
	if err != nil {
		return nil, err
	}
	// Included parts can satisfy internal needs. Their capabilities and
	// configuration never become the composing Blueprint's public promise.
	parts := map[string]doc{}
	for _, part := range refs(out["includes"]) {
		if strings.HasPrefix(part, "Blueprint/") {
			included, err := resolveBlueprint(a, part, append(path, key))
			if err != nil {
				return nil, err
			}
			parts[part] = included
		} else if strings.HasPrefix(part, "Product/") && a.logical(part) != nil {
			parts[part] = a.logical(part)
		} else {
			return nil, fmt.Errorf("unknown included part %s", part)
		}
	}
	needs := maps.Clone(obj(out["requires"]))
	for part, body := range parts {
		for id, rule := range obj(body["requires"]) {
			if needs == nil {
				needs = doc{}
			}
			needs[part+"#"+id] = rule
		}
	}
	if needs != nil {
		out["requires"] = needs
		for id, rule := range needs {
			caps := refs(obj(rule)["capabilities"])
			if len(caps) == 0 || obj(rule)["access"] != nil {
				continue
			}
			matches := []string{}
			for part, body := range parts {
				if strings.HasPrefix(id, part+"#") {
					continue
				}
				offers := capabilityIDs(body["provides"], false)
				if !slices.ContainsFunc(caps, func(cap string) bool { return !slices.Contains(offers, cap) }) {
					matches = append(matches, part)
				}
			}
			if len(matches) == 1 {
				if out["internalFulfillment"] == nil {
					out["internalFulfillment"] = doc{}
				}
				obj(out["internalFulfillment"])[id] = matches[0]
				delete(needs, id)
			}
		}
	}
	return out, nil
}
