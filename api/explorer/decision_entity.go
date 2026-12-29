package main

import (
	"encoding/json"
	"io"
	"maps"
	"net/http"
	"slices"
	"strings"
)

// A requirement may name approvers and expected artifacts. Actual decisions,
// evidence and other external records have no write path in the catalog.
func hasExternalRecords(value any) bool {
	return containsManagedFields(value, false)
}

func containsManagedFields(value any, metadata bool) bool {
	for key, child := range obj(value) {
		switch strings.ToLower(key) {
		case "governance", "approval", "reviews", "review", "confirmation", "confirmations", "certification", "certifications", "exception", "exceptions":
			return true
		case "lifecycle", "current", "status", "phase", "support":
			if metadata {
				return true
			}
		case "approvals", "evidence":
			if metadata || list(child) == nil || slices.ContainsFunc(list(child), func(v any) bool { return str(v) == "" }) {
				return true
			}
		}
		if containsManagedFields(child, metadata) {
			return true
		}
	}
	return slices.ContainsFunc(list(value), func(v any) bool { return containsManagedFields(v, metadata) })
}

// All record writes share the journal's optimistic concurrency check. A
// non-Contract edit advances the global sequence but never invents an agreement.
func (api *atlasAPI) decisionEntity(w http.ResponseWriter, r *http.Request, history []decisionRevision, path string) {
	head := history[len(history)-1]
	send := func(status int, body any) {
		if status == 200 && r.Method == "GET" && r.URL.Query().Get("format") == "yaml" {
			w.Header().Set("Content-Type", "application/yaml")
			_, _ = io.WriteString(w, render(body))
			return
		}
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(body)
	}
	fail := func(code int, err string) { send(code, doc{"error": err}) }
	catalog := searchDecisionCatalog(history, nil)
	var record doc
	key, action := path, ""
	for _, row := range catalog["records"].([]doc) {
		id := str(row["key"])
		if id == path {
			key, action, record = id, "", row
			break
		}
		if rest, ok := strings.CutPrefix(path, id+"/"); ok && !strings.Contains(rest, "/") {
			key, action, record = id, rest, row
		}
	}
	if record == nil {
		fail(404, "Unknown record")
		return
	}
	if r.Method == "GET" {
		switch action {
		case "":
			send(200, record)
		case "specification":
			send(200, record["specification"])
		case "effective":
			spec := record["effective"]
			if spec == nil {
				spec = record["specification"]
			}
			send(200, spec)
		case "relationships":
			rows := slices.DeleteFunc(catalog["edges"].([]doc), func(edge doc) bool { return edge["from"] != key && edge["to"] != key })
			send(200, rows)
		default:
			fail(404, "Unknown record perspective")
		}
		return
	}
	if head.Current.Records[key] == nil || record["kind"] == "Contract" {
		fail(405, "Use a Contract to change this record")
		return
	}
	operation := r.Method + " " + action
	if operation != "PATCH metadata" && operation != "POST validate" && operation != "PUT specification" {
		fail(405, "Unsupported record operation")
		return
	}
	var body doc
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 512*1024))
	if dec.Decode(&body) != nil || dec.Decode(new(any)) != io.EOF {
		fail(400, "Expected a JSON object")
		return
	}
	if number(body["expected"]) != float64(head.Sequence) {
		fail(409, stale.Error())
		return
	}
	delete(body, "expected")
	next := deepDecision(head.Current)
	updated := next.Records[key]
	switch operation {
	case "PATCH metadata":
		patch := obj(body["metadata"])
		if len(patch) == 0 {
			fail(400, "Provide metadata")
			return
		}
		if containsManagedFields(patch, true) {
			fail(400, "Only descriptive metadata can be edited here")
			return
		}
		md := obj(updated["metadata"])
		if md == nil {
			md = doc{}
			updated["metadata"] = md
		}
		maps.Copy(md, patch)
		if updated["kind"] == "Capability" {
			class := maps.Clone(md)
			class["classification"] = "Technical"
			if md["domain"] == "business" {
				class["classification"] = "Business"
			}
			if err := validateClassification(&Entity{Kind: "Capability", ID: str(updated["id"]), Metadata: class}); err != nil {
				fail(400, err.Error())
				return
			}
		}
	case "POST validate", "PUT specification":
		if !next.editableDraft(key) {
			fail(409, "Only a draft Blueprint or Policy may be edited")
			return
		}
		spec, err := parseDefinition(str(body["yaml"]))
		if err != nil {
			fail(400, err.Error())
			return
		}
		if len(spec) == 0 || hasExternalRecords(spec) {
			fail(400, "Provide a specification without external review records")
			return
		}
		updated["specification"] = spec
		if updated["kind"] == "Blueprint" {
			effective, err := blueprintSpec(next, key)
			if err != nil {
				fail(400, err.Error())
				return
			}
			if len(list(effective["provides"])) == 0 {
				fail(400, "Blueprint must provide a Capability")
				return
			}
			record["effective"] = effective
			record["specificationDigest"] = specDigest(&Entity{Specification: spec})
		}
	}
	// A Capability's domain decides who can provide it, so even a metadata
	// edit can invalidate production. Only a Contract may change that.
	if issues := append(validateLogicalRecords(next), validateSelection(next)...); len(issues) > 0 {
		fail(400, strings.Join(issues, " · "))
		return
	}
	if action != "validate" {
		if err := api.store.appendDecision(r.Context(), head.Sequence, decisionRevision{Current: next, Edited: key}); err != nil {
			if err == stale {
				fail(409, stale.Error())
			} else {
				fail(503, "Record unavailable")
			}
			return
		}
		head.Sequence++
	}
	maps.Copy(record, updated)
	record["sequence"] = head.Sequence
	send(200, record)
}
