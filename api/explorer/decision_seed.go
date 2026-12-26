package main

import (
	_ "embed"
	"fmt"
	"maps"
	"slices"
	"strings"
)

//go:embed decision_seed.yaml
var decisionFixture string

func decisionFixtureData() doc {
	d, err := parseDefinition(decisionFixture)
	if err != nil {
		panic(err) // Source-controlled seed, never a user submission.
	}
	return d
}

func decisionExamples() []doc {
	return fixtureContracts(decisionFixtureData()["examples"], "Assess")
}

func fixtureContracts(items any, status string) []doc {
	var examples []doc
	for _, item := range list(items) {
		spec := obj(item)
		contract := doc{"kind": "Contract", "id": spec["id"], "name": spec["name"], "version": "1", "lifecycle": doc{"status": status}, "specification": spec}
		delete(spec, "id")
		delete(spec, "name")
		spec["baseline"] = doc{"source": "current"}
		examples = append(examples, contract)
	}
	return examples
}

// Seed each released agreement through the normal resolver. Its before/after
// states remain inspectable even after later consumers adopt the offering.
func initialDecisions(c Catalog) ([]decisionRevision, error) {
	history := []decisionRevision{decisionSeed(c)}
	for _, contract := range fixtureContracts(decisionFixtureData()["releases"], "Released") {
		prev := history[len(history)-1]
		contract["baselineSequence"] = prev.Sequence
		next, _, issues := proposal(prev.Current, prev.Current, contract)
		if len(issues) > 0 {
			return nil, fmt.Errorf("seed %s: %s", agreementID(contract), strings.Join(issues, "; "))
		}
		history = append(history, decisionRevision{Sequence: prev.Sequence + 1, Contract: contract, Current: next})
	}
	return history, nil
}

// The existing synthetic catalog supplies the stable technology and business
// definitions. Technical and business capabilities share a stable identity.
func decisionCatalog(c Catalog) map[string]doc {
	records := map[string]doc{}
	selected := map[string]*Entity{}
	for _, key := range slices.Sorted(maps.Keys(c)) {
		e := c[key]
		kind, id, name := e.Kind, e.ID, e.Name
		md, spec := maps.Clone(e.Metadata), doc{}
		switch kind {
		case "Blueprint":
			spec = decisionBlueprint(e.Specification)
		case "Product":
			spec = copyState(e.Specification)
			spec["provides"] = stableDecisionRefs(e.Specification["provides"], "")
		case "Capability":
			if md["classification"] == "Business" {
				md["domain"] = "business"
				delete(md, "classification")
				if id == "order-processing" {
					id, name = "order-management", "Order Management"
				}
			}
		case "InformationObject":
			kind = "Information"
			md["classification"] = obj(e.Specification["architecture"])["classification"]
			if id == "record" || id == "export" {
				id = "order-" + id
			}
		default:
			continue
		}
		ref := kind + "/" + id
		record := doc{"kind": kind, "id": id, "name": name, "metadata": md, "specification": spec}
		if kind == "Blueprint" {
			ref = key
			record["version"] = e.Version
			record["lifecycle"] = e.Lifecycle

		}
		// Stable identities use the designated production revision. Never
		// let another historical revision overwrite the selected definition.
		if prior := selected[ref]; prior != nil && (prior.Lifecycle["current"] == true || e.Lifecycle["current"] != true) {
			continue
		}
		selected[ref], records[ref] = e, record
	}
	return records
}

// Preserve the opinionated pattern and its constraints, not the Terraform
// resources that once sat between a Blueprint and each underlying Product.
func decisionBlueprint(source doc) doc {
	spec := copyState(source)
	spec["includes"] = stableDecisionRefs(source["includes"], "product")
	spec["provides"] = stableDecisionRefs(source["implements"], "capability")
	delete(spec, "implements")
	needs := doc{}
	for name, input := range obj(obj(spec["interfaces"])["inputs"]) {
		if d := obj(input); d["requires"] != nil {
			needs[name] = doc{"capabilities": stableDecisionRefs(d["requires"], ""), "optional": d["required"] != true}
			delete(d, "requires")
		}
	}
	if len(needs) > 0 {
		spec["requires"] = needs
	}
	for key, value := range obj(spec["configuration"]) {
		obj(spec["configuration"])[key] = doc{"default": value}
	}
	return spec
}

func stableDecisionRefs(values any, field string) []any {
	result := []any{}
	for _, value := range list(values) {
		ref := str(value)
		if field != "" {
			ref = str(obj(value)[field])
		}
		if parts := strings.Split(ref, "/"); len(parts) >= 2 {
			key := parts[0] + "/" + parts[1]
			if !slices.Contains(result, any(key)) {
				result = append(result, key)
			}
		}
	}
	return result
}

func decisionSeed(c Catalog) decisionRevision {
	data := decisionFixtureData()
	const origin = "Contract/initial-architecture/0"
	current := architecture{Records: decisionCatalog(c), Implementations: map[string]doc{}, Bindings: map[string]doc{}, Origins: map[string]string{}}
	for key, extension := range obj(data["extensions"]) {
		if spec := obj(current.Records[key]["specification"]); spec != nil {
			for field, value := range obj(extension) {
				if field == "provides" {
					value = append(list(spec[field]), list(value)...)
				}
				if obj(spec[field]) != nil && obj(value) != nil {
					maps.Copy(obj(spec[field]), obj(value))
					continue
				}
				spec[field] = value
			}
		}
	}
	logical := doc{}
	var subjects []any
	input := obj(data["records"])
	for _, key := range slices.Sorted(maps.Keys(input)) {
		spec := obj(input[key])
		parts := strings.Split(key, "/")
		md := doc{}
		maps.Copy(md, obj(spec["metadata"]))
		delete(spec, "metadata")
		if bucket := str(spec["bucket"]); bucket != "" {
			md["bucket"], md["stream"] = bucket, "Engineering"
			if bucket == "Security" || bucket == "Networking" {
				md["stream"] = "Core · POSING"
			}
			delete(spec, "bucket")
		}
		record := doc{"kind": parts[0], "id": parts[1], "name": spec["name"], "metadata": md, "specification": spec}
		delete(spec, "name")
		if len(parts) == 3 {
			record["version"] = parts[2]
			record["lifecycle"] = doc{"status": "Published", "support": "Supported"}
			if life := obj(md["lifecycle"]); life != nil {
				record["lifecycle"] = life
			}
		}
		current.Records[key] = record
		if parts[0] != "Application" && parts[0] != "Platform" {
			continue
		}
		// A registered identity with no architecture joins the agreement
		// that first defines its components, rather than the baseline.
		if len(spec) == 0 {
			continue
		}
		subjects = append(subjects, key)
		current.Origins["logical:"+key] = origin
		if spec["includes"] != nil {
			logical[key] = doc{"includes": spec["includes"]}
		}
		for component, body := range obj(spec["components"]) {
			logical[key+"#"+component] = body
			current.Origins["logical:"+key+":components:"+component] = origin
			current.Origins["logical:"+key+"#"+component] = origin
		}
	}
	choices, links, invalid := bindingChanges(current, list(data["bindings"]))
	if len(invalid) > 0 {
		panic(invalid[0])
	}
	for key, selection := range choices {
		current.Implementations[key] = selection
		current.Origins["implementations:"+key] = origin
	}
	for _, b := range links {
		slot, err := bindingSlot(current, b)
		if err != nil {
			panic(err)
		}
		if current.Bindings[slot] != nil {
			panic("duplicate binding " + slot)
		}
		_, b["requirement"], _ = strings.Cut(slot, "|")
		current.Bindings[slot] = b
		current.Origins["bindings:"+slot] = origin
	}
	contract := doc{
		"kind": "Contract", "id": "initial-architecture", "name": "Initial production architecture", "version": "0",
		"lifecycle": doc{"status": "Released"}, "baselineSequence": 0,
		"specification": doc{
			"inputs": data["inputs"], "gaps": data["gaps"],
			"scopes":   subjects,
			"baseline": doc{"source": "empty"},
			"target":   doc{"logical": logical, "bindings": data["bindings"]},
		},
	}
	current.Records[origin] = copyState(contract)
	current.Scopes = map[string][]string{origin: refs(subjects)}
	return decisionRevision{Sequence: 1, Contract: copyState(contract), Current: current, Examples: fixtureContracts(data["examples"], "Assess")}
}
