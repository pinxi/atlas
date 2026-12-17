package main

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
)

// Resources are immutable children. A single platform write carries the complete
// diagram and materializes addressable vertices for enterprise traversal.
func resource(p Doc, key string) Doc {
	r := maps.Clone(object(object(p["nodes"])[key]))
	if r == nil {
		return nil
	}
	r["platform"], r["key"], r["type"] = p["id"], key, "Resource"
	r["id"] = str(p["id"]) + "/" + key
	r["logical"] = str(p["logical"]) + "/" + key
	r["version"] = p["version"]
	for _, k := range []string{"owner", "unit"} {
		if str(r[k]) == "" && p[k] != nil {
			r[k] = p[k]
		}
	}
	return r
}

func validateResource(c Catalog, id string) error {
	d := c[id]
	p := c[str(d["platform"])]
	if p["type"] != "Platform" || !reflect.DeepEqual(resource(p, str(d["key"])), d) {
		return fmt.Errorf("%s: resource must belong to the declared platform revision", id)
	}
	return nil
}

func validatePlatform(c Catalog, id string) error {
	p := c[id]
	nodes := object(p["nodes"])
	for _, k := range []string{"applications", "flows"} {
		if _, ok := p[k]; ok && list(p[k]) == nil {
			return fmt.Errorf("%s.%s: expected array", id, k)
		}
	}
	if len(nodes) == 0 && len(list(p["applications"])) == 0 {
		return fmt.Errorf("%s: expected applications or resources", id)
	}
	for i, app := range list(p["applications"]) {
		found := false
		for _, s := range c {
			if s["type"] == "Snapshot" && s["logical"] == str(app) {
				found = true
				break
			}
		}
		if !found {
			return fmt.Errorf("%s.applications[%d]: unknown application %v", id, i, app)
		}
	}
	for key, n := range nodes {
		if snap, ok := object(n)["snapshot"]; ok {
			d := c[str(snap)]
			if d["type"] != "Snapshot" || !slices.Contains(list(p["applications"]), d["logical"]) {
				return fmt.Errorf("%s.nodes.%s.snapshot: expected a revision of a grouped application", id, key)
			}
		}
		if key == "" || strings.ContainsAny(key, "/@") || str(object(n)["label"]) == "" || c[id+"/"+key]["type"] != "Resource" {
			return fmt.Errorf("%s.nodes.%s: require a named resource", id, key)
		}
	}
	for i, raw := range list(p["flows"]) {
		f := object(raw)
		if nodes[str(f["source"])] == nil || nodes[str(f["target"])] == nil {
			return fmt.Errorf("%s.flows[%d]: unknown endpoint", id, i)
		}
		if str(f["kind"]) == "" || slices.Contains([]string{"contains", "pinsVariant", "specializes", "configures", "provisions", "requires", "derivedFrom", "uses", "groupsApplication", "includesResource"}, str(f["kind"])) || str(f["label"]) == "" || (f["layer"] != "network" && f["layer"] != "functional") {
			return fmt.Errorf("%s.flows[%d]: specify a distinct flow kind, label and network or functional layer", id, i)
		}
	}
	return nil
}
