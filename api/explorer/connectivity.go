package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

func outputNames(v any) []string {
	if m := obj(v); m != nil {
		return slices.Sorted(maps.Keys(m))
	}
	return refs(v)
}

func checkBounds(constraints, cfg doc) error {
	for field, raw := range obj(constraints["validation"]) {
		value, ok := cfg[field].(float64)
		var bounds struct{ Minimum, Maximum *float64 }
		if !ok || obj(raw) == nil || decode(obj(raw), &bounds) != nil || bounds.Minimum == nil && bounds.Maximum == nil ||
			bounds.Minimum != nil && value < *bounds.Minimum || bounds.Maximum != nil && value > *bounds.Maximum {
			return fmt.Errorf("invalid bounds or value for %s", field)
		}
	}
	return nil
}

// Only whole-field references into the selected Product and configuration are
// allowed. No expressions are evaluated and no global catalog search is needed.
func (c Catalog) resolveInterfaces(spec, cfg doc) (doc, error) {
	iface := obj(spec["interfaces"])
	if iface == nil {
		return nil, nil
	}
	outputs := obj(iface["outputs"])
	if outputs == nil {
		return iface, nil
	}
	iface = copyState(iface)
	products := map[string]string{}
	for _, v := range list(spec["includes"]) {
		d := obj(v)
		products[str(d["id"])] = str(d["product"])
	}
	for name, v := range obj(iface["outputs"]) {
		out := obj(v)
		if field, conditional := out["enabledBy"]; conditional {
			enabled, valid := cfg[str(field)].(bool)
			if !valid || str(field) == "" {
				return nil, fmt.Errorf("output %s must reference a boolean configuration key", name)
			}
			if !enabled {
				delete(obj(iface["outputs"]), name)
				continue
			}
		}
		if str(out["type"]) == "" {
			return nil, fmt.Errorf("missing type for output %s", name)
		}
		var traits doc
		if out["product"] != nil {
			return nil, fmt.Errorf("output %s must reference an included Product via source", name)
		}
		if src := str(out["source"]); src != "" {
			local, field, _ := strings.Cut(src, ".")
			product := c[products[local]]
			if product == nil || product.Kind != "Product" {
				return nil, fmt.Errorf("missing Product for %s", src)
			}
			traits = obj(product.Specification["characteristics"])
			native := obj(obj(traits["interfaces"])[field])
			if native == nil || native["type"] != out["type"] {
				return nil, fmt.Errorf("unknown or incompatible Product interface %s", src)
			}
			if native["access"] == "read-only" && slices.Contains(refs(out["operations"]), "write") {
				return nil, fmt.Errorf("output %s cannot write to read-only Product interface %s", name, src)
			}
			if out["enabledBy"] != nil && slices.Equal(refs(out["operations"]), []string{"read"}) && native["access"] != "read-only" {
				return nil, fmt.Errorf("expected dedicated read-only Product interface for %s", name)
			}
			out["product"] = product.Key()
		}
		net := obj(out["connectivity"])
		if net == nil && out["connectivity"] == nil {
			continue
		}
		if via := str(net["via"]); via != "" {
			if len(net) != 1 || obj(iface["inputs"])[via] == nil {
				return nil, fmt.Errorf("invalid connectivity delegation %s", via)
			}
			continue
		}
		if net == nil || (out["type"] != "endpoint" && out["type"] != "kafkaBroker") {
			return nil, fmt.Errorf("invalid connectivity on %s", name)
		}
		for k, v := range net {
			ref := str(v)
			if !strings.HasPrefix(ref, "${") {
				continue
			}
			path := strings.TrimSuffix(ref[2:], "}")
			var value any
			switch {
			case strings.HasPrefix(path, "configuration."):
				value = cfg[strings.TrimPrefix(path, "configuration.")]
			case strings.HasPrefix(path, "product.engine."):
				engine := obj(obj(traits["engines"])[str(cfg["engine"])])
				value = engine[strings.TrimPrefix(path, "product.engine.")]
			case strings.HasPrefix(path, "product."):
				value = traits[strings.TrimPrefix(path, "product.")]
			}
			if value == nil || !strings.HasSuffix(ref, "}") {
				return nil, fmt.Errorf("unresolved interface value %s", ref)
			}
			net[k] = value
		}
		if net["from"] != nil || net["to"] != nil {
			return nil, fmt.Errorf("output %s cannot select Contract endpoints", name)
		}
		if net["management"] == "product" {
			if len(net) != 1 || obj(traits["replication"])["management"] != "product" {
				return nil, fmt.Errorf("product-managed %s cannot specify network settings", name)
			}
			continue
		}
		if err := checkNetwork(net); err != nil {
			return nil, fmt.Errorf("output %s: %w", name, err)
		}
	}
	return iface, nil
}

func checkNetwork(net doc) error {
	if strings.TrimSpace(str(net["protocol"])) == "" {
		return fmt.Errorf("missing protocol")
	}
	for k, v := range net {
		switch k {
		case "port":
			p := number(v)
			if p < 1 || p > 65535 || float64(int(p)) != p {
				return fmt.Errorf("invalid port")
			}
		case "from", "to", "transport", "protocol", "encryption", "authentication", "network", "tlsMinimumVersion":
			if strings.TrimSpace(str(v)) == "" {
				return fmt.Errorf("invalid %s", k)
			}
		default:
			return fmt.Errorf("unknown connectivity field %s", k)
		}
	}
	return nil
}

func deriveConnections(state doc) error {
	implementations := map[string]doc{}
	for _, v := range list(state["implementations"]) {
		r := obj(v)
		implementations[str(r["id"])] = r
	}
	for ref, v := range obj(state["providers"]) {
		implementations[ref] = obj(v)
	}
	type pair struct{ from, to string }
	links := map[pair]doc{}
	var rows, bindings []any
	for _, v := range list(state["connectivity"]) {
		row := maps.Clone(obj(v))
		if err := checkNetwork(row); err != nil {
			return err
		}
		key := pair{str(row["from"]), str(row["to"])}
		if links[key] != nil {
			return fmt.Errorf("duplicate connection %v", key)
		}
		row["origin"] = "declared"
		links[key] = row
		rows = append(rows, row)
	}
	for _, v := range list(state["bindings"]) {
		b := maps.Clone(obj(v))
		bindings = append(bindings, b)
		key := pair{str(b["from"]), str(b["to"])}
		source, target := implementations[key.from], implementations[key.to]
		input, output := str(b["input"]), str(b["output"])
		in := obj(obj(obj(source["interfaces"])["inputs"])[input])
		out := obj(obj(obj(target["interfaces"])["outputs"])[output])
		req, defaults := obj(in["connectivity"]), obj(out["connectivity"])
		via := str(defaults["via"])
		if via != "" {
			var broker doc
			for _, v := range list(state["bindings"]) {
				edge := obj(v)
				if edge["from"] == key.to && edge["input"] == via {
					if broker != nil {
						return fmt.Errorf("ambiguous broker binding")
					}
					broker = edge
				}
			}
			if broker == nil {
				return fmt.Errorf("missing %s.%s binding", key.to, via)
			}
			key.to = str(broker["to"])
			output = str(broker["output"])
			target = implementations[key.to]
			out = obj(obj(obj(target["interfaces"])["outputs"])[str(broker["output"])])
			defaults = obj(out["connectivity"])
			if defaults == nil || defaults["via"] != nil {
				return fmt.Errorf("unresolved network path via %s", via)
			}
		}
		// A topic delegates its clients to the broker. It is not itself a network client.
		delegated := false
		for _, o := range obj(obj(source["interfaces"])["outputs"]) {
			if input != "" && obj(obj(o)["connectivity"])["via"] == input {
				delegated = true
			}
		}
		if delegated {
			continue
		}
		extra := obj(b["properties"])["connectivity"]
		link := links[key]
		if defaults["management"] == "product" || req["management"] == "product" {
			if link != nil {
				return fmt.Errorf("managed replication cannot declare a network path")
			}
			if defaults["management"] != "product" || req["management"] != "product" || extra != nil {
				return fmt.Errorf("incompatible managed binding %v", key)
			}
			b["management"] = "product"
			continue
		}
		if extra != nil {
			if defaults == nil || obj(extra) == nil {
				return fmt.Errorf("expected endpoint constraints for %v", key)
			}
			for k, v := range obj(extra) {
				if (k != "network" && k != "tlsMinimumVersion") || strings.TrimSpace(str(v)) == "" {
					return fmt.Errorf("invalid binding constraint %s", k)
				}
			}
		}
		if defaults != nil {
			if link == nil {
				link = doc{"from": key.from, "to": key.to, "origin": "derived"}
				links[key] = link
				rows = append(rows, link)
			} else if link["origin"] == "declared" {
				link["origin"] = "augmented"
			}
			for _, fields := range []doc{defaults, obj(extra)} {
				for k, value := range fields {
					if old, exists := link[k]; exists && old != value {
						return fmt.Errorf("conflicting %s for %v", k, key)
					}
					link[k] = value
				}
			}
			evidence := doc{"input": input, "output": output, "consumer": source["blueprint"], "provider": target["blueprint"]}
			if via != "" {
				evidence["via"] = b["to"]
				evidence["brokerInput"] = via
			}
			if export := obj(obj(target["exports"])[output]); export != nil {
				evidence["provider"] = export["blueprint"]
				evidence["providerState"] = export["state"]
			}
			if out["product"] != nil {
				evidence["product"] = out["product"]
			}
			if link["evidence"] != nil {
				return fmt.Errorf("ambiguous connection for %v", key)
			}
			link["evidence"] = evidence
		}
		if link == nil {
			if req != nil && target != nil {
				state["connectivityFindings"] = append(list(state["connectivityFindings"]), fmt.Sprintf("%s.%s → %s.%s: provider connectivity unspecified", key.from, input, key.to, output))
			}
			continue
		}
		if allowed := refs(req["protocols"]); len(allowed) > 0 && link["protocol"] != "tcp" && link["protocol"] != "udp" && !slices.Contains(allowed, str(link["protocol"])) {
			return fmt.Errorf("incompatible protocol for %v", key)
		}
		if req["encryption"] == "required" && (str(link["encryption"]) == "" || strings.EqualFold(str(link["encryption"]), "none")) {
			return fmt.Errorf("encryption required for %v", key)
		}
	}
	if rows != nil {
		state["connectivity"] = rows
	}
	if bindings != nil {
		state["bindings"] = bindings
	}
	return nil
}
