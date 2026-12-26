package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"gopkg.in/yaml.v3"
	"io"
	"maps"
	"reflect"
	"regexp"
	"slices"
	"strings"
)

type doc = map[string]any
type Entity struct {
	historical    doc
	Kind          string `json:"kind"`
	ID            string `json:"id"`
	Name          string `json:"name"`
	Version       string `json:"version"`
	Metadata      doc    `json:"metadata"`
	Lifecycle     doc    `json:"lifecycle"`
	Governance    doc    `json:"governance"`
	Specification doc    `json:"specification"`
	Provenance    doc    `json:"provenance"`
	Audit         doc    `json:"audit"`
}
type Catalog map[string]*Entity

var recordVersion = regexp.MustCompile(`^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`)

func (e *Entity) Key() string { return e.Kind + "/" + e.ID + "/" + e.Version }
func (e *Entity) alias() string {
	if k := str(e.Metadata["key"]); k != "" {
		return k
	}
	return e.ID
}
func list(v any) []any     { a, _ := v.([]any); return a }
func str(v any) string     { s, _ := v.(string); return s }
func obj(v any) doc        { d, _ := v.(doc); return d }
func number(v any) float64 { n, _ := v.(float64); return n }
func raw(v any) json.RawMessage {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return b
}
func refs(v any) []string {
	out := []string{}
	for _, r := range list(v) {
		out = append(out, str(r))
	}
	return out
}
func render(v any) string {
	var x any
	if json.Unmarshal(raw(v), &x) != nil {
		return ""
	}
	var b bytes.Buffer
	if obj(x)["kind"] == "Contract" || obj(x)["scope"] != nil || obj(obj(x)["specification"])["scope"] != nil {
		// Read an agreement in authoring order even after a JSONB round trip.
		var root yaml.Node
		if err := root.Encode(x); err != nil {
			return ""
		}
		orderAgreementYAML(&root)
		x = &root
	}
	enc := yaml.NewEncoder(&b)
	enc.SetIndent(2)
	if err := enc.Encode(x); err != nil {
		return ""
	}
	return b.String()
}

func orderAgreementYAML(node *yaml.Node) {
	for _, child := range node.Content {
		orderAgreementYAML(child)
	}
	if node.Kind != yaml.MappingNode {
		return
	}
	fields := strings.Fields("kind id name version metadata lifecycle governance specification provenance audit baseline target states basedOn source application implementations boundary applications platforms workflows requires subjects blueprint configuration representations object implementation bindings from input to output representation properties connectivity specifies includes ref role sequence decision scope objective capabilities exclusions mappings disposition fromState toState subject relationship type dependencies assumptions constraints risks requirements category intent description affects impact mitigation acceptanceCriteria measurement metric operator value unit testing criteria evidenceRequirements classification tests issuer approvalRequirements domain purpose authority")
	ordered := make([]*yaml.Node, 0, len(node.Content))
	for _, key := range fields {
		for i := 0; i < len(node.Content); i += 2 {
			if node.Content[i].Value == key {
				ordered = append(ordered, node.Content[i:i+2]...)
			}
		}
	}
	for i := 0; i < len(node.Content); i += 2 {
		if !slices.Contains(fields, node.Content[i].Value) {
			ordered = append(ordered, node.Content[i:i+2]...)
		}
	}
	node.Content = ordered
}

// Accept only a single JSON-compatible mapping. Avoid implicit dates,
// alias expansion and merge keys that obscure authored values.
func parseDefinition(s string) (doc, error) {
	dec := yaml.NewDecoder(strings.NewReader(s))
	var root yaml.Node
	if err := dec.Decode(&root); err != nil {
		return nil, err
	}
	if dec.Decode(new(yaml.Node)) != io.EOF {
		return nil, errors.New("expected one YAML document")
	}
	var check func(*yaml.Node) error
	check = func(n *yaml.Node) error {
		switch n.Tag {
		case "", "!!map", "!!seq", "!!null", "!!int", "!!float", "!!str", "!!bool":
		case "!!timestamp":
			n.Tag = "!!str"
		default:
			return fmt.Errorf("unsupported YAML type %s", n.Tag)
		}
		if n.Kind == yaml.AliasNode {
			return errors.New("aliases are unsupported")
		}
		for i, ch := range n.Content {
			if n.Kind == yaml.MappingNode && i%2 == 0 && ch.Tag != "!!str" {
				return errors.New("expected string keys")
			}
			if err := check(ch); err != nil {
				return err
			}
		}
		return nil
	}
	if err := check(&root); err != nil {
		return nil, err
	}
	var d doc
	if err := root.Decode(&d); err != nil {
		return nil, err
	}
	b, err := json.Marshal(d)
	if err != nil || d == nil {
		return nil, errors.New("expected JSON-compatible object")
	}
	var normalized doc
	err = json.Unmarshal(b, &normalized)
	return normalized, err
}

type Edge struct {
	From         string `json:"from"`
	To           string `json:"to"`
	Relationship string `json:"relationship"`
	Properties   doc    `json:"properties"`
}
type resolved struct {
	ReadinessIssue  string            `json:"readinessIssue,omitempty"`
	Classifications []doc             `json:"classifications,omitempty"`
	Specification   doc               `json:"specification"`
	Origins         map[string]string `json:"origins"`
	YAML            string            `json:"yaml"`
}

func (c Catalog) resolve(key string) (resolved, error) {
	r, err := c.effective(key)
	if err == nil {
		r.YAML = render(r.Specification)
	}
	return r, err
}

func (c Catalog) effective(key string) (resolved, error) {
	r, err := c.resolvePattern(key, map[string]bool{})
	if err == nil && c[key].Kind == "Contract" {
		obligations := doc{}
		for _, v := range list(c[key].Specification["states"]) {
			state := str(obj(v)["id"])
			refsByPin := doc{}
			selected := obj(obj(c[key].Specification["selections"])[state])
			for _, pin := range selected {
				k, id, _ := strings.Cut(str(pin), "#")
				if child := c[k]; child != nil {
					applies := acceptanceScope(child, id)
					for _, row := range list(child.Specification["requirements"]) {
						req := obj(row)
						if applies[str(req["id"])] {
							refsByPin[str(pin)] = append(list(refsByPin[str(pin)]), req["id"])
						}
					}
				}
			}
			obligations[state] = doc{"included": refsByPin, "open": append([]string{}, stateAcceptanceIssues(c[key], state)...)}
		}
		r.Specification["obligations"] = obligations
	}
	if err == nil && c[key].Kind == "Blueprint" {
		r.Specification["interfaces"], err = c.resolveInterfaces(r.Specification, obj(r.Specification["configuration"]))
	}
	return r, err
}

func (c Catalog) resolvePattern(key string, active map[string]bool) (resolved, error) {
	if c[key] == nil || active[key] {
		return resolved{}, fmt.Errorf("missing or cyclic reference %q", key)
	}
	active[key] = true
	defer delete(active, key)
	r := resolved{Specification: doc{}, Origins: map[string]string{}}
	r.Classifications = c.classifications(key)
	chain := []string{}
	for key != "" {
		if c[key] == nil || (len(chain) > 0 && c[key].Kind != "Blueprint") || slices.Contains(chain, key) {
			return r, fmt.Errorf("missing or cyclic specialization %s", key)
		}
		chain = append(chain, key)
		key = str(c[key].Specification["specializes"])
	}
	var merge func(doc, doc, string, string)
	merge = func(dst, src doc, path, origin string) {
		for field, v := range src {
			p := path + field
			if nested := obj(v); nested != nil {
				if obj(dst[field]) == nil {
					dst[field] = doc{}
				}
				merge(obj(dst[field]), nested, p+".", origin)
				continue
			}
			if ((p == "includes" || p == "implements") && c[origin].Kind == "Blueprint") || p == "interfaces.outputs" {
				a := list(dst[field])
				if a == nil {
					a = []any{}
				}
				for _, item := range list(v) {
					id := str(item)
					if m := obj(item); m != nil {
						id = str(m["id"]) + str(m["capability"])
					} else if _, ok := item.(string); !ok {
						continue
					} else if slices.Contains(a, item) {
						continue
					}
					// A concrete variant can supply Product evidence for the
					// outcome declared on the abstract family.
					if p == "implements" && id != "" {
						i := slices.IndexFunc(a, func(prior any) bool { return obj(prior)["capability"] == id && len(list(obj(prior)["through"])) == 0 })
						if i >= 0 {
							a[i] = item
							r.Origins[p+"."+id] = origin
							continue
						}
					}
					a = append(a, item)
					r.Origins[p+"."+id] = origin
				}
				dst[field] = a
				continue
			}
			dst[field] = v
			r.Origins[p] = origin
		}
	}
	slices.Reverse(chain)
	for i, k := range chain {
		s := c[k].Specification
		if i > 0 {
			// A pattern without configuration can delegate its entire schema to its variants.
			inherited := r.Specification["configuration"] != nil || r.Specification["constraints"] != nil
			if inherited {
				if _, err := configured(k, r.Specification, obj(s["configuration"]), nil, "", ""); err != nil {
					return r, err
				}
			}
			for name, v := range obj(obj(s["interfaces"])["inputs"]) {
				if inherited, exists := obj(obj(r.Specification["interfaces"])["inputs"])[name]; exists && !reflect.DeepEqual(inherited, v) {
					return r, fmt.Errorf("%s cannot change inherited interface %s", k, name)
				}
			}
			if inherited && s["constraints"] != nil {
				return r, errors.New("specializations cannot replace inherited constraints")
			}
		}
		merge(r.Specification, s, "", k)
	}
	if c[chain[0]].Kind == "Blueprint" {
		if err := c.resolveInclusions(&r, active); err != nil {
			return r, err
		}
	}
	if c[chain[0]].Kind == "Contract" {
		cache := map[string]resolved{}
		var states []any
		for _, s := range list(r.Specification["states"]) {
			st := maps.Clone(obj(s))
			var items []any
			for _, x := range list(st["implementations"]) {
				item := maps.Clone(obj(x))
				ref := str(item["blueprint"])
				if c[ref] == nil || c[ref].Kind != "Blueprint" {
					return r, fmt.Errorf("expected concrete Blueprint %q", ref)
				}
				bp, ok := cache[ref]
				if !ok {
					var err error
					bp, err = c.resolvePattern(ref, active)
					if err != nil {
						return r, err
					}
					cache[ref] = bp
				}
				prefix := "states." + str(st["id"]) + ".implementations." + str(item["id"]) + "."
				for f, origin := range bp.Origins {
					r.Origins[prefix+f] = origin
				}
				origin := str(obj(obj(obj(r.Specification["origins"])[str(st["id"])])["implementations"])[str(item["id"])])
				if origin == "" {
					origin = chain[0]
				}
				cfg, err := configured(ref, bp.Specification, obj(item["configuration"]), r.Origins, prefix+"configuration.", origin)
				if err != nil {
					return r, err
				}
				item["configuration"] = cfg
				fields := doc{}
				for path := range bp.Origins {
					if field, ok := strings.CutPrefix(path, "configuration."); ok {
						fields[field] = r.Origins[prefix+path]
					}
				}
				item["configurationOrigins"] = fields
				item["interfaces"], err = c.resolveInterfaces(bp.Specification, cfg)
				if err != nil {
					return r, err
				}
				items = append(items, item)
			}
			st["implementations"] = items
			if err := c.resolveProviders(st); err != nil {
				return r, err
			}
			if err := c.resolveInformation(st, obj(obj(r.Specification["origins"])[str(st["id"])])); err != nil {
				return r, err
			}
			if err := deriveConnections(st); err != nil {
				return r, fmt.Errorf("%s: %w", st["id"], err)
			}
			states = append(states, st)
		}
		r.Specification["states"] = states
	}
	if err := checkBounds(obj(r.Specification["constraints"]), obj(r.Specification["configuration"])); err != nil {
		return r, err
	}
	if err := validateCapacity(obj(r.Specification["configuration"])); err != nil {
		return r, err
	}
	return r, nil
}

// Included patterns are namespaced under their local ID. Only specialization
// inherits public ports and implemented capabilities.
func (c Catalog) resolveInclusions(r *resolved, active map[string]bool) error {
	includes := slices.Clone(list(r.Specification["includes"]))
	seen := map[string]bool{}
	for i, item := range includes {
		d := obj(item)
		id := str(d["id"])
		if !token.MatchString(id) || seen[id] {
			return fmt.Errorf("ambiguous Blueprint inclusion %q", id)
		}
		seen[id] = true
		ref := str(d["blueprint"])
		if ref == "" {
			continue
		}
		if c[ref] == nil || c[ref].Kind != "Blueprint" {
			return fmt.Errorf("missing included Blueprint %s", ref)
		}
		child, err := c.resolvePattern(ref, active)
		if err != nil {
			return err
		}
		// Copy before attaching resolved content. The original JSONB document must stay authored.
		expanded := maps.Clone(d)
		expanded["effective"] = child.Specification
		includes[i] = expanded
		for path, origin := range child.Origins {
			r.Origins["includes."+id+".effective."+path] = origin
		}
		cfg := obj(r.Specification["configuration"])
		if cfg == nil {
			cfg = doc{}
			r.Specification["configuration"] = cfg
		}
		if _, exists := cfg[id]; exists {
			return fmt.Errorf("configuration shadows included Blueprint %q", id)
		}
		cfg[id] = obj(child.Specification["configuration"])
		if obj(cfg[id]) == nil {
			cfg[id] = doc{}
		}
		for path, origin := range child.Origins {
			if strings.HasPrefix(path, "configuration.") {
				r.Origins["configuration."+id+"."+strings.TrimPrefix(path, "configuration.")] = origin
			}
		}
	}
	if includes != nil {
		r.Specification["includes"] = includes
	}
	return nil
}

func validateResolvedConfig(bp string, r resolved, config doc) error {
	_, err := configured(bp, r.Specification, config, nil, "", "")
	return err
}

// Apply only declared edits. A partial nested override must preserve sibling
// defaults and the included pattern's own fixed values and origins.
func configured(bp string, spec, config doc, origins map[string]string, prefix, source string) (doc, error) {
	cfg := maps.Clone(obj(spec["configuration"]))
	if cfg == nil {
		cfg = doc{}
	}
	constraints := obj(spec["constraints"])
	children := map[string]doc{}
	for _, row := range list(spec["includes"]) {
		d := obj(row)
		if child := obj(d["effective"]); child != nil {
			children[str(d["id"])] = child
		}
	}
	for k, v := range config {
		if child := children[k]; child != nil {
			if obj(v) == nil {
				return nil, fmt.Errorf("%s: expected configuration for %s", bp, k)
			}
			result, err := configured(bp+"."+k, child, obj(v), origins, prefix+k+".", source)
			if err != nil {
				return nil, err
			}
			cfg[k] = result
			continue
		}
		if !slices.Contains(refs(constraints["overrides"]), k) || slices.Contains(refs(constraints["fixed"]), k) {
			return nil, fmt.Errorf("%s: invalid override %s", bp, k)
		}
		if reflect.TypeOf(v) != reflect.TypeOf(cfg[k]) || v == nil {
			return nil, fmt.Errorf("invalid type for %s", k)
		}
		switch x := v.(type) {
		case float64:
			if x < 0 || float64(int(x)) != x {
				return nil, fmt.Errorf("invalid integer %s", k)
			}
		case string:
			if strings.TrimSpace(x) == "" {
				return nil, fmt.Errorf("empty override %s", k)
			}
		case bool:
		default:
			return nil, fmt.Errorf("%s: expected scalar override %s", bp, k)
		}
		cfg[k] = v
		if origins != nil {
			origins[prefix+k] = source
		}
	}
	if err := checkBounds(constraints, cfg); err != nil {
		return nil, err
	}
	return cfg, validateCapacity(cfg)
}
func validateCapacity(cfg doc) error {
	if cfg["desired"] != nil {
		for _, k := range []string{"min", "desired", "max"} {
			v, ok := cfg[k].(float64)
			if !ok || v < 0 || v != float64(int(v)) {
				return fmt.Errorf("invalid scaling value %s", k)
			}
		}
		if number(cfg["min"]) > number(cfg["desired"]) || number(cfg["desired"]) > number(cfg["max"]) {
			return errors.New("expected min ≤ desired ≤ max")
		}
		if strings.TrimSpace(str(cfg["instanceType"])) == "" {
			return errors.New("invalid instanceType")
		}
	}
	return nil
}

var token = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]*$`)
