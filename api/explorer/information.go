package main

import (
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
)

func informationBinding(b doc) bool { return strings.HasPrefix(str(b["from"]), "InformationObject/") }

// Project information exceptions once, alongside inferred physical locations.
// Do not feed effective Blueprint settings back into the authored state decoder.
func projectionInput(s, effective doc) doc {
	d := maps.Clone(s)
	var bindings, locations []any
	for _, v := range list(s["bindings"]) {
		if !informationBinding(obj(v)) {
			bindings = append(bindings, v)
		}
	}
	for _, v := range list(effective["representations"]) {
		r := maps.Clone(obj(v))
		delete(r, "derivation")
		locations = append(locations, r)
	}
	d["bindings"] = bindings
	d["representations"] = locations
	return d
}

func (c Catalog) resolveInformation(s, origins doc) error {
	parts, err := c.stateSubjects(s)
	if err != nil {
		return err
	}
	impl := map[string]doc{}
	bySubject := map[string][]string{}
	for _, v := range list(s["implementations"]) {
		r := obj(v)
		id := str(r["id"])
		impl[id] = r
		for _, sub := range refs(r["subjects"]) {
			bySubject[sub] = append(bySubject[sub], id)
		}
	}
	// A shared database may have different roles for different datasets.
	homes := map[string]string{}
	for subject := range bySubject {
		owner, id, _ := strings.Cut(subject, "#")
		if e := c[parts[owner]]; e != nil {
			for _, v := range list(e.Specification["components"]) {
				if obj(v)["id"] != id {
					continue
				}
				for _, item := range list(obj(v)["information"]) {
					if obj(item)["role"] == "authoritative" {
						homes[str(obj(item)["object"])] = subject
					}
				}
			}
		}
	}
	recovery := func(id, ref string) bool {
		subject := homes[ref]
		if subject != "" && !slices.Contains(bySubject[subject], id) {
			return false
		}
		return alignmentRole(impl[id], subject) == "recovery"
	}
	var links, locations []any
	exceptions := map[[3]string]bool{}
	replication := map[string]doc{}
	authority := map[string]string{}
	// Included legacy Contracts may still carry explicitly frozen locations.
	for _, v := range list(s["representations"]) {
		r := obj(v)
		ref, id, role := str(r["object"]), str(r["implementation"]), str(r["role"])
		exceptions[[3]string{ref, id, role}] = true
		if role == "authoritative" {
			authority[ref] = id
		}
		locations = append(locations, r)
	}
	// Information exceptions become locations in the effective view. Reindex
	// provenance with the filtered rows, preserving authored indices separately.
	bindingOrigins, locationOrigins := doc{}, obj(origins["representations"])
	if locationOrigins == nil {
		locationOrigins = doc{}
	}
	for index, v := range list(s["bindings"]) {
		origin := obj(origins["bindings"])[strconv.Itoa(index)]
		b := obj(v)
		from, to := str(b["from"]), str(b["to"])
		if !informationBinding(b) {
			if origin != nil {
				bindingOrigins[strconv.Itoa(len(links))] = origin
			}
			links = append(links, maps.Clone(b))
			if b["input"] == "replicationSource" {
				replication[from] = b
			}
			continue
		}
		props := obj(b["properties"])
		role := str(props["role"])
		k := [3]string{from, to, role}
		if c[from] == nil || impl[to] == nil || !slices.Contains([]string{"authoritative", "recovery", "transport", "exchange", "cache", "replica", "archive"}, role) || exceptions[k] || len(b) != 3 || len(props) != 1 {
			return fmt.Errorf("invalid information binding %v", k)
		}
		if role == "recovery" && !recovery(to, from) {
			return fmt.Errorf("expected recovery target for %s", from)
		}
		if role == "authoritative" {
			if authority[from] != "" || recovery(to, from) {
				return fmt.Errorf("conflicting authority for %s", from)
			}
			authority[from] = to
		}
		exceptions[k] = true
		location := doc{"object": from, "implementation": to, "role": role, "derivation": "explicit binding"}
		locationKey := strconv.Itoa(len(locations))
		if role == "transport" {
			cfg := obj(impl[to]["configuration"])
			locationKey = c[from].ID
			location["id"] = locationKey
			location["configuration"] = doc{"topic": cfg["topic"], "partitions": cfg["partitions"]}
		}
		if origin != nil {
			locationOrigins[locationKey] = origin
		}
		locations = append(locations, location)
	}
	for _, sub := range slices.Sorted(maps.Keys(bySubject)) {
		owner, local, _ := strings.Cut(sub, "#")
		e := c[parts[owner]]
		if e == nil {
			continue
		}
		for _, v := range list(e.Specification["components"]) {
			if obj(v)["id"] != local {
				continue
			}
			for _, entry := range list(obj(v)["information"]) {
				info := obj(entry)
				ref, role := str(info["object"]), str(info["role"])
				candidates := []string{}
				for _, id := range bySubject[sub] {
					if alignmentRole(impl[id], sub) != "recovery" {
						candidates = append(candidates, id)
					}
				}
				if len(candidates) > 1 {
					candidates = slices.DeleteFunc(candidates, func(id string) bool { return alignmentRole(impl[id], sub) != "primary" })
				}
				if len(candidates) != 1 {
					if role == "authoritative" && authority[ref] == "" {
						return fmt.Errorf("ambiguous authority for %s on %s", ref, sub)
					}
					continue
				}
				id := candidates[0]
				if exceptions[[3]string{ref, id, role}] {
					continue
				}
				if role == "authoritative" {
					if authority[ref] != "" && authority[ref] != id {
						if exceptions[[3]string{ref, authority[ref], role}] {
							continue
						}
						return fmt.Errorf("conflicting authority for %s", ref)
					}
					authority[ref] = id
				}
				r := doc{"object": ref, "implementation": id, "role": role, "derivation": parts[owner] + "#" + local}
				if role == "transport" {
					cfg := obj(impl[id]["configuration"])
					if cfg["topic"] == nil {
						continue
					}
					r["configuration"] = doc{"topic": cfg["topic"], "partitions": cfg["partitions"]}
					if c[ref] == nil {
						return fmt.Errorf("unknown information object %s", ref)
					}
					r["id"] = c[ref].ID

				}
				locations = append(locations, r)
			}
		}
	}
	for _, id := range slices.Sorted(maps.Keys(replication)) {
		edge := replication[id]
		source := str(edge["to"])
		coverage := obj(obj(obj(impl[id]["interfaces"])["inputs"])["replicationSource"])["coverage"]
		subset := obj(edge["properties"])["includes"]
		if subset != nil && len(list(subset)) == 0 {
			return fmt.Errorf("empty replication subset")
		}
		for _, ref := range refs(subset) {
			if authority[ref] != source || source == "" {
				return fmt.Errorf("unknown replication source for %s", ref)
			}
		}
		for _, ref := range slices.Sorted(maps.Keys(authority)) {
			if authority[ref] != source {
				continue
			}
			if subset != nil && !slices.Contains(refs(subset), ref) {
				if exceptions[[3]string{ref, id, "recovery"}] {
					return fmt.Errorf("excluded recovery copy %s", ref)
				}
				continue
			}
			if (coverage != "complete" && subset == nil) || !recovery(id, ref) || exceptions[[3]string{ref, id, "recovery"}] {
				continue
			}
			locations = append(locations, doc{"object": ref, "implementation": id, "role": "recovery", "derivation": id + ".replicationSource → " + source})
		}
	}
	for index, v := range locations {
		loc := obj(v)
		id := str(loc["implementation"])
		if loc["derivation"] == nil {
			continue
		}
		key := strconv.Itoa(index)
		if named := str(loc["id"]); named != "" {
			key = named
		}
		if source := obj(origins["implementations"])[id]; source != nil && locationOrigins[key] == nil {
			locationOrigins[key] = source
		}
		if loc["role"] == "transport" {
			for _, edge := range links {
				b := obj(edge)
				if b["to"] == id {
					if b["representation"] != nil && b["representation"] != loc["id"] {
						return fmt.Errorf("ambiguous transport on %s", id)
					}
					b["representation"] = loc["id"]
				}
			}
		}
	}
	if origins != nil {
		origins["bindings"] = bindingOrigins
		origins["representations"] = locationOrigins
	}
	if len(locations) > 0 {
		s["representations"] = locations
	}
	if s["bindings"] != nil {
		s["bindings"] = links
	}
	return nil
}
