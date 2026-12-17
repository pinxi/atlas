package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
)

//go:embed streams.json
var streamData []byte

var streams []struct {
	Name    string `json:"name"`
	Buckets []struct {
		Name     string `json:"name"`
		Includes string `json:"includes"`
	} `json:"buckets"`
}

func init() {
	if err := json.Unmarshal(streamData, &streams); err != nil {
		panic(err)
	}
}

func validateClassification(e *Entity) error {
	m := e.Metadata
	if e.Kind != "Capability" {
		if (e.Kind == "Product" || e.Kind == "Blueprint") && (m["stream"] != nil || m["bucket"] != nil || m["capability"] != nil) {
			return fmt.Errorf("%s derives classification from its capabilities", e.Key())
		}
		return nil
	}
	if m["classification"] == "Business" && m["stream"] == nil && m["bucket"] == nil {
		return nil
	}
	if m["classification"] == "Technical" {
		for _, s := range streams {
			if s.Name == m["stream"] {
				for _, b := range s.Buckets {
					if b.Name == m["bucket"] {
						return nil
					}
				}
			}
		}
	}
	return fmt.Errorf("invalid Capability classification, stream or bucket for %s", e.Key())
}

// Classifications describe supported functionality, never configured or verified
// outcomes. Composition alone does not grant vendor functionality.
func (c Catalog) classifications(key string) []doc {
	e := c[key]
	if e == nil {
		return nil
	}
	byRef := map[string]doc{}
	add := func(ref, implementation, origin string) {
		cap := c[ref]
		if cap == nil || cap.Kind != "Capability" || cap.Metadata["classification"] != "Technical" {
			return
		}
		if byRef[ref] == nil {
			bucket := cap.Metadata["bucket"]
			byRef[ref] = doc{"ref": ref, "name": cap.Name, "stream": cap.Metadata["stream"], "bucket": bucket, "capability": bucket, "sources": []doc{}}
		}
		if implementation == "" {
			return
		}
		source := doc{"implementation": implementation}
		if origin != "" {
			source["blueprint"] = origin
		}
		byRef[ref]["sources"] = append(byRef[ref]["sources"].([]doc), source)
	}
	switch e.Kind {
	case "Capability":
		add(key, "", "")
	case "Product":
		for _, ref := range refs(e.Specification["provides"]) {
			add(ref, key, "")
		}
	case "Blueprint":
		seen := map[string]bool{}
		for e != nil && e.Kind == "Blueprint" && !seen[e.Key()] {
			seen[e.Key()] = true
			for _, row := range list(e.Specification["implements"]) {
				x := obj(row)
				cap := str(x["capability"])
				found := false
				for _, sel := range list(e.Specification["includes"]) {
					item := obj(sel)
					if slices.Contains(refs(x["through"]), str(item["id"])) {
						add(cap, str(item["product"])+str(item["blueprint"]), e.Key())
						found = true
					}
				}
				if !found {
					add(cap, e.Key(), e.Key())
				}
			}
			e = c[str(e.Specification["specializes"])]
		}
	}
	keys := make([]string, 0, len(byRef))
	for ref := range byRef {
		keys = append(keys, ref)
	}
	slices.Sort(keys)
	var result []doc
	for _, ref := range keys {
		result = append(result, byRef[ref])
	}
	return result
}
