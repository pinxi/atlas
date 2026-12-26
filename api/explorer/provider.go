package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

// Resolve a logical output against one exact provider state. Keep the provider
// implementation outside the consumer inventory and return its evidence.
func (c Catalog) resolveProviders(s doc) error {
	providers := doc{}
	seen := map[string]bool{}
	for _, pin := range refs(s["providerStates"]) {
		root, id, _ := strings.Cut(pin, "#")
		e := c[root]
		if e == nil || e.Kind != "Contract" || id == "" || seen[pin] {
			return fmt.Errorf("invalid provider state %s", pin)
		}
		seen[pin] = true
		src := contractState(e, id, "")
		if src == nil {
			return fmt.Errorf("missing provider state %s", pin)
		}
		if err := c.checkProviderPath(src, map[string]bool{pin: true}); err != nil {
			return err
		}
		matched := false
		for _, ref := range refs(src["platforms"]) {
			if !slices.Contains(refs(s["externalReferences"]), ref) {
				continue
			}
			matched = true
			platform := c[ref]
			if platform == nil || platform.Kind != "Platform" {
				return fmt.Errorf("unknown provider %s", ref)
			}
			for _, v := range list(platform.Specification["components"]) {
				part := obj(v)
				alias := "Platform/" + platform.ID + "#" + str(part["id"])
				if providers[alias] != nil {
					return fmt.Errorf("ambiguous provider %s", alias)
				}
				spec, err := c.resolveExport(src, pin, alias, part)
				if err != nil {
					return err
				}
				providers[alias] = spec
			}
		}
		if !matched {
			return fmt.Errorf("provider %s outside external references", pin)
		}
	}
	if len(providers) > 0 {
		s["providers"] = providers
	}
	return nil
}

func (c Catalog) checkProviderPath(s doc, path map[string]bool) error {
	for _, ref := range refs(s["providerStates"]) {
		if path[ref] {
			return fmt.Errorf("provider cycle at %s", ref)
		}
		key, id, _ := strings.Cut(ref, "#")
		if c[key] == nil {
			return fmt.Errorf("unknown provider state %s", ref)
		}
		path[ref] = true
		if err := c.checkProviderPath(contractState(c[key], id, ""), path); err != nil {
			return err
		}
		delete(path, ref)
	}
	return nil
}

func (c Catalog) resolveExport(s doc, pin, alias string, component doc) (doc, error) {
	declared := obj(obj(component["interfaces"])["outputs"])
	outputs, exports, explicit := doc{}, doc{}, map[string]bool{}
	var capabilities []any
	for _, v := range list(s["implementations"]) {
		impl := obj(v)
		if !slices.Contains(refs(impl["subjects"]), alias) {
			continue
		}
		key := str(impl["blueprint"])
		if c[key] == nil {
			return nil, fmt.Errorf("unknown provider pattern %s", key)
		}
		bp, err := c.resolvePattern(key, map[string]bool{})
		if err != nil {
			return nil, err
		}
		cfg, err := configured(key, bp.Specification, obj(impl["configuration"]), nil, "", "")
		if err != nil {
			return nil, err
		}
		iface, err := c.resolveInterfaces(bp.Specification, cfg)
		if err != nil {
			return nil, err
		}
		capabilities = append(capabilities, list(bp.Specification["implements"])...)
		mapping := obj(impl["exports"])
		for name := range mapping {
			if declared[name] == nil {
				return nil, fmt.Errorf("unknown export %s.%s", alias, name)
			}
		}
		for _, name := range slices.Sorted(maps.Keys(declared)) {
			output := name
			value, override := mapping[name]
			if override {
				output = str(value)
			}
			if explicit[name] && !override {
				continue
			}
			actual := obj(obj(iface["outputs"])[output])
			if actual == nil || actual["type"] != obj(declared[name])["type"] {
				if override {
					return nil, fmt.Errorf("incompatible export %s.%s", alias, name)
				}
				continue
			}
			if outputs[name] != nil && explicit[name] == override {
				exports[name] = nil
				continue
			}
			explicit[name] = override
			outputs[name] = actual
			exports[name] = doc{"state": pin, "implementation": impl["id"], "blueprint": key, "output": output}
		}
	}
	for name := range declared {
		if exports[name] == nil {
			return nil, fmt.Errorf("missing or ambiguous export %s.%s in %s", alias, name, pin)
		}
	}
	return doc{"interfaces": doc{"outputs": outputs}, "exports": exports, "implements": capabilities}, nil
}

func orphanIssues(e *Entity) []string {
	var issues []string
	for _, v := range list(e.Specification["states"]) {
		s := obj(v)
		used := map[string]bool{}
		for _, group := range []string{"bindings", "representations", "connectivity"} {
			for _, link := range list(s[group]) {
				for _, field := range []string{"from", "to", "implementation"} {
					used[str(obj(link)[field])] = true
				}
			}
		}
		for _, impl := range list(s["implementations"]) {
			r := obj(impl)
			if len(refs(r["subjects"])) == 0 && !used[str(r["id"])] {
				issues = append(issues, fmt.Sprintf("%s: orphan implementation %s", s["id"], r["id"]))
			}
		}
	}
	return issues
}
