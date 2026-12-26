package main

import (
	"maps"
	"reflect"
	"slices"
	"strings"
)

// Follow fulfillment and outgoing dependencies only. Sharing a provider does
// not put sibling tenants, their bindings or their evidence on this path.
func assessmentPath(a architecture, subjects []string, via string, inputs []informationInput) doc {
	implementations, bindings := doc{}, doc{}
	resolved := effectiveBindings(a)
	var visit func(string, string)
	visit = func(key, requirement string) {
		if _, seen := implementations[key]; seen {
			return
		}
		item := a.Implementations[key]
		implementations[key] = item
		if provider := str(item["provider"]); provider != "" && (requirement == "" || provider == requirement) {
			visit(provider, "")
		}
		for slot, b := range resolved {
			if b["from"] == key && (requirement == "" || b["requirement"] == requirement || b["to"] == requirement) {
				bindings[slot] = b
				visit(str(b["to"]), "")
			}
		}
	}
	for _, subject := range subjects {
		if _, ok := a.Implementations[subject]; ok {
			visit(subject, via)
		}
		for key := range a.Implementations {
			if strings.HasPrefix(key, subject+"#") {
				visit(key, via)
			}

		}
	}
	path := doc{"implementations": implementations, "bindings": bindings}
	if len(inputs) > 0 {
		graph := publications(a)
		for _, input := range inputs {
			if !graph.inputs[input] {
				continue
			}
			path["information"] = append(list(path["information"]), doc{
				"consumer": input.consumer, "information": input.info, "publishers": graph.supply(input).publishers,
			})
		}
	}
	return path
}

func reassessments(history []decisionRevision, live, next architecture, c doc, controls []doc, impact ...doc) []doc {
	reviews := []doc{}
	// A released requirement remains traceable even when another Contract
	// supplies the replacement. Atlas records only what must be reassessed.
	for _, r := range history {
		if obj(r.Contract["lifecycle"])["status"] != "Released" || agreementID(r.Contract) == agreementID(c) {
			continue
		}
		for _, item := range list(obj(obj(r.Contract["specification"])["inputs"])["requirements"]) {
			req := obj(item)
			subjects := refs(req["appliesTo"])
			if len(subjects) == 0 {
				continue
			}
			via := str(req["via"])
			var inputs []informationInput
			for _, row := range impact {
				info, consumer := str(row["information"]), str(row["subject"])
				if info == "" || via != "" && row["via"] != via || req["information"] != nil && info != req["information"] {
					continue
				}
				owner, _, _ := strings.Cut(consumer, "#")
				if slices.Contains(subjects, consumer) || slices.Contains(subjects, owner) {
					inputs = append(inputs, informationInput{consumer, info, str(row["via"])})
				}
			}
			current, proposed := assessmentPath(live, subjects, via, inputs), assessmentPath(next, subjects, via, inputs)
			var terms []doc
			for _, rule := range controls {
				if slices.Contains(subjects, str(rule["subject"])) && (via == "" || obj(proposed["implementations"])[str(rule["provider"])] != nil) {
					terms = append(terms, rule)
				}
			}
			if reflect.DeepEqual(current, proposed) && len(terms) == 0 {
				continue
			}
			reviews = append(reviews, doc{"review": agreementID(r.Contract) + "#" + str(req["id"]), "description": req["description"], "subjects": subjects, "criteria": req["criteria"], "terms": terms, "agreed": assessmentPath(r.Current, subjects, via, inputs), "current": current, "proposed": proposed, "status": "Reassess"})
		}
	}
	return reviews
}

// Group repeated findings while retaining every consumer's paths through
// provider selections, specializations and included Blueprints.
func blueprintAdvisories(next architecture, changes []doc) []doc {
	grouped := map[string]doc{}
	var visit func(string, string, []string)
	visit = func(subject, key string, path []string) {
		if key == "" || slices.Contains(path, key) {
			return
		}
		path = append(slices.Clone(path), key)
		if selection := next.Implementations[key]; selection != nil {
			visit(subject, str(selection["provider"]), path)
			visit(subject, str(selection["blueprint"]), path)
			return
		}
		if !strings.HasPrefix(key, "Blueprint/") {
			return
		}
		r := next.Records[key]
		life := obj(obj(r["metadata"])["lifecycle"])
		if life == nil {
			life = obj(r["lifecycle"])
		}
		add := func(message string) {
			id := strings.Join([]string{subject, key, message}, "|")
			row := grouped[id]
			if row == nil {
				severity, action := "soft", "Review selection"
				if strings.EqualFold(str(life["deprecation"]), "hard") || strings.Contains(strings.ToLower(message), "hard") || message == "Retired" {
					severity, action = "hard", "Replace or obtain external approval"
				}
				row = doc{"subject": subject, "blueprint": key, "message": message, "severity": severity, "action": action, "paths": [][]string{}}
				grouped[id] = row
			}
			paths := row["paths"].([][]string)
			i, found := slices.BinarySearchFunc(paths, path, slices.Compare[[]string])
			if !found {
				row["paths"] = slices.Insert(paths, i, path)
			}
		}
		if status := str(life["status"]); status != "" && status != "Published" && status != "Current" {
			add(status)
		}
		if support := str(life["support"]); support != "" && support != "Supported" {
			add(support)
		}
		spec := obj(r["specification"])
		visit(subject, str(spec["specializes"]), path)
		for _, part := range refs(spec["includes"]) {
			if strings.HasPrefix(part, "Blueprint/") {
				visit(subject, part, path)
			}
		}
	}
	for _, change := range changes {
		subject, _, _ := strings.Cut(str(change["key"]), "|")
		if change["section"] == "bindings" {
			visit(subject, str(obj(change["effectiveAfter"])["to"]), []string{subject})
		} else {
			visit(subject, subject, nil)
		}
	}
	findings := []doc{}
	for _, id := range slices.Sorted(maps.Keys(grouped)) {
		findings = append(findings, grouped[id])
	}
	return findings
}
