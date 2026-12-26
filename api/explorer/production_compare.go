package main

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
)

func contractState(e *Entity, id, role string) doc {
	for _, row := range list(e.Specification["states"]) {
		d := obj(row)
		if id != "" && d["id"] == id || id == "" && d["role"] == role {
			return d
		}
	}
	return nil
}

// A local implementation ID can change between states. Match by stable logical
// subject set or the explicit responsibility for repeated/supporting selections.
func responsibility(r doc) string {
	if key := str(r["responsibility"]); key != "" {
		return key
	}
	keys := refs(r["subjects"])
	slices.Sort(keys)
	return strings.Join(keys, " + ")
}

func responsibilityMap(s doc) map[string]string {
	ids := map[string]string{}
	for _, v := range list(s["implementations"]) {
		d := obj(v)
		ids[str(d["id"])] = responsibility(d)
	}
	return ids
}

func comparableState(s doc) doc {
	ids := responsibilityMap(s)
	engines := map[string]string{}
	for _, v := range list(s["implementations"]) {
		r := obj(v)
		engines[str(r["id"])] = strings.ToLower(str(obj(r["configuration"])["engine"]))
	}
	endpoint := func(v any) string {
		if k, ok := ids[str(v)]; ok {
			return k
		}
		return str(v)
	}
	result := doc{}
	for _, group := range []string{"implementations", "bindings", "representations", "connectivity"} {
		for _, row := range list(s[group]) {
			d := maps.Clone(obj(row))
			delete(d, "metadata")
			switch group {
			case "implementations":
				delete(d, "configurationOrigins")
				if d["specifies"] != nil {
					delete(d, "role")
				}
				delete(d, "interfaces")
			case "connectivity":
				delete(d, "origin")
				delete(d, "evidence")
				// Older declarations may put a transport in the protocol field.
				// Only supply an application protocol when the pinned engine proves it.
				protocol := strings.ToLower(str(d["protocol"]))
				transport := strings.ToLower(str(d["transport"]))
				if (protocol == "tcp" || protocol == "udp") && (transport == "" || transport == protocol) {
					transport = protocol
					protocol = engines[str(d["to"])]
					delete(d, "protocol")
				}
				if protocol != "" {
					d["protocol"] = protocol
				}
				if transport != "" {
					d["transport"] = transport
				}
			}
			var label string
			switch group {
			case "implementations":
				label = responsibility(d)
				if d["specifies"] != nil {
					delete(d, "responsibility")
				}
				delete(d, "id")
				delete(d, "name")
				subjects := refs(d["subjects"])
				slices.Sort(subjects)
				d["subjects"] = subjects
			case "representations":
				// Configuration belongs to the topic Implementation. A derived location
				// must not introduce a second partition change in the same comparison.
				if d["derivation"] != nil {
					delete(d, "configuration")
					delete(d, "derivation")
				}
				if id := str(d["id"]); id != "" {
					label = id
					d["implementation"] = endpoint(d["implementation"])
				} else {
					label = endpoint(d["implementation"]) + " " + str(d["object"]) + " " + str(d["role"])
					delete(d, "implementation")
				}
			default:
				label = strings.TrimSpace(endpoint(d["from"]) + " → " + endpoint(d["to"]) + " " + str(d["input"]))
				delete(d, "from")
				delete(d, "to")
			}
			k := group + "[" + label + "]"
			for i := 2; result[k] != nil; i++ {
				k = fmt.Sprintf("%s[%s] %d", group, label, i)
			}
			result[k] = d
		}
	}
	for _, v := range list(s["direct"]) {
		result["direct["+compositionKey("direct", v)+"]"] = v
	}
	for _, group := range []string{"platforms", "applications", "externalReferences", "workflows", "providerStates"} {
		for _, pin := range refs(s[group]) {
			k, _, _ := strings.Cut(pin, "/")
			parts := strings.Split(pin, "/")
			if len(parts) > 1 {
				k += "/" + parts[1]
			}
			name := group
			if group == "providerStates" {
				name = "requires"
			}
			result[name+"["+k+"]"] = pin
		}
	}
	result["boundary"] = s["boundary"]
	return result
}

func stateComparison(e *Entity, from, to doc) doc {
	changes := []doc{}
	var compare func(string, any, any)
	compare = func(path string, a, b any) {
		if reflect.DeepEqual(a, b) {
			return
		}
		if obj(a) != nil && obj(b) != nil {
			keys := maps.Clone(obj(a))
			maps.Copy(keys, obj(b))
			for _, key := range slices.Sorted(maps.Keys(keys)) {
				compare(strings.TrimPrefix(path+"."+key, "."), obj(a)[key], obj(b)[key])
			}
			return
		}
		changes = append(changes, doc{"field": path, "before": a, "after": b})
	}
	compare("", comparableState(from), comparableState(to))
	return doc{"from": from["id"], "to": to["id"], "changes": changes, "mappings": e.Specification["mappings"]}
}
