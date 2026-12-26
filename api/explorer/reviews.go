package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"maps"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

var stale = errors.New("record changed, refresh before saving")

func save(ctx context.Context, e *Entity, project bool) error {
	seq := number(e.Audit["sequence"])
	e.Audit["sequence"] = seq + 1
	e.Audit["updatedAt"] = time.Now().UTC().Format(time.RFC3339Nano)
	tag, err := db.Exec(ctx, `UPDATE atlas_records SET body=$1 WHERE kind=$2 AND id=$3 AND version=$4 AND (body#>>'{audit,sequence}')::bigint=$5`, storedBody(e), e.Kind, e.ID, e.Version, int64(seq))
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return stale
	}
	dirty = dirty || project
	return nil
}
func graphEdges(ctx context.Context, c Catalog) ([]Edge, error) {
	if dirty {
		if err := (&workspace{Catalog: c}).project(ctx); err != nil {
			return nil, err
		}
		dirty = false
	}
	session := driver.NewSession(ctx, neo4j.SessionConfig{})
	defer session.Close(ctx)
	rows, err := session.Run(ctx, `MATCH (a:Explorer)-[r]->(b:Explorer) RETURN a.id,type(r),b.id,properties(r) ORDER BY a.id,type(r),b.id,r.scope,r.input`, nil)
	if err != nil {
		return nil, err
	}
	edges := []Edge{}
	for rows.Next(ctx) {
		v := rows.Record().Values
		edges = append(edges, Edge{From: str(v[0]), To: str(v[2]), Relationship: str(v[1]), Properties: obj(v[3])})
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if len(edges) == 0 {
		return nil, errors.New("missing projection")
	}
	return edges, nil
}

func entityAPI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	send := func(code int, v any) { w.WriteHeader(code); json.NewEncoder(w).Encode(v) }
	fail := func(code int, msg string) { send(code, doc{"error": msg}) }
	unavailable := func(err error) { log.Print(err); fail(503, "Catalog temporarily unavailable") }
	lock.Lock()
	defer lock.Unlock()
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	c, err := loadCatalog(ctx)
	if err != nil {
		unavailable(err)
		return
	}
	q := r.URL.Query()
	if r.URL.Path == "/api/entities" {
		out := []*Entity{}
		for _, k := range slices.Sorted(maps.Keys(c)) {
			e := c[k]
			if (q.Get("kind") == "" || q.Get("kind") == e.Kind) && (q.Get("status") == "" || q.Get("status") == e.Lifecycle["status"]) && strings.Contains(strings.ToLower(k+" "+e.Name+" "+str(e.Metadata["purpose"])), strings.ToLower(q.Get("q"))) {
				if e.Kind == "Contract" && q.Get("effective") != "false" {
					eff, err := c.effective(k)
					if err != nil {
						fail(400, err.Error())
						return
					}
					view := *e
					view.Specification = eff.Specification
					e = &view
				}
				out = append(out, e)
			}
		}
		send(200, out)
		return
	}
	key := r.PathValue("kind") + "/" + r.PathValue("id") + "/" + r.PathValue("version")
	action := r.PathValue("action")
	legacy := strings.HasPrefix(r.URL.Path, "/api/blueprints/")
	if legacy {
		action = "reviews"
		for _, e := range c {
			if e.Kind == "Blueprint" && e.alias() == r.PathValue("id") {
				key = e.Key()
				break
			}
		}
	}
	e := c[key]
	if e == nil {
		fail(404, "Unknown revision")
		return
	}
	if e.Kind == "Contract" && contractAction(ctx, w, r, c, e, action) {
		return
	}
	if r.Method == "GET" {
		if state := r.PathValue("state"); state != "" {
			if e.Kind != "Contract" || contractState(e, state, "") == nil {
				fail(404, "Unknown Contract state")
				return
			}
			eff, err := c.effective(key)
			if err != nil {
				fail(400, err.Error())
				return
			}
			payload := doc{"contract": key, "state": contractState(&Entity{Specification: eff.Specification}, state, "")}
			for _, field := range []string{"origins", "selections", "findings"} {
				payload[field] = obj(e.Specification[field])[state]
			}
			send(200, payload)
			return
		}
		switch action {
		case "roadmap":
			if e.Kind != "Platform" {
				fail(404, "Expected a Platform")
				return
			}
			send(200, c.roadmap(e))
		case "changes":
			if e.Kind != "Contract" {
				fail(404, "Expected a Contract")
				return
			}
			from, to := q.Get("from"), q.Get("to")
			if from == "" || to == "" || from == to || contractState(e, from, "") == nil || contractState(e, to, "") == nil {
				fail(400, "Choose two different Contract states")
				return
			}
			result := c.scenario(e, from, to)
			if result == nil {
				result = doc{"contract": e.ID + "/" + e.Version, "from": from, "to": to, "changes": []doc{}}
			}
			send(200, result)
		case "", "specification":
			var v any = e
			if action == "" && q.Get("effective") == "true" {
				eff, err := c.effective(key)
				if err != nil {
					fail(400, err.Error())
					return
				}
				view := *e
				view.Specification = eff.Specification
				v = &view
			}
			if action != "" {
				v = authored(e.Specification)
			}
			if q.Get("format") == "yaml" {
				w.Header().Set("Content-Type", "application/yaml")
				io.WriteString(w, render(v))
				return
			}
			send(200, v)
		case "effective":
			eff, err := c.resolve(key)
			if err != nil {
				fail(400, err.Error())
				return
			}
			send(200, eff)
		case "relationships", "impact", "eligibility":
			edges, err := graphEdges(ctx, c)
			if err != nil {
				dirty = true
				unavailable(err)
				return
			}
			switch action {
			case "impact":
				if id := q.Get("implementation"); id != "" {
					state := q.Get("state")
					if e.Kind != "Contract" || state == "" || !slices.ContainsFunc(list(contractState(e, state, "")["implementations"]), func(v any) bool { return obj(v)["id"] == id }) {
						fail(400, "Choose an Implementation in the selected Contract state")
						return
					}
					send(200, implementationImpact(c, edges, key, state, id))
					return
				}
				send(200, impact(c, edges, key))
			case "eligibility":
				send(200, eligibility(c, edges, key))
			default:
				send(200, c.relationships(key, edges, q.Get("scope")))
			}
		default:
			fail(404, "Unknown perspective")
		}
		return
	}
	if map[string]string{"current": "PUT", "reviews": "POST", "metadata": "PATCH", "specification": "PUT", "validate": "POST"}[action] != r.Method {
		fail(405, "Unsupported operation")
		return
	}
	// Historical evidence can still be appended, but the definition and pin are frozen.
	if action != "validate" && action != "reviews" && e.Lifecycle["supersededBy"] != nil {
		fail(409, "Superseded definitions are read-only")
		return
	}
	var body doc
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256*1024))
	if dec.Decode(&body) != nil || body == nil || dec.Decode(new(any)) != io.EOF {
		fail(400, "Expected one JSON object")
		return
	}
	if legacy {
		if body["version"] != e.Version || body["expectedCount"] != float64(len(list(e.Governance["reviews"]))) {
			fail(409, stale.Error())
			return
		}
		delete(body, "version")
		delete(body, "expectedCount")
	} else {
		if body["expected"] != e.Audit["sequence"] {
			fail(409, stale.Error())
			return
		}
		delete(body, "expected")
	}
	project := false
	switch action {
	case "current":
		previous, ok := body["previous"].(string)
		if !ok || len(body) != 1 || e.Lifecycle["status"] != "Published" {
			fail(400, "Provide previous version and choose a published revision")
			return
		}
		if err = selectCurrent(ctx, c, e, previous); err != nil {
			if errors.Is(err, stale) {
				fail(409, stale.Error())
			} else {
				unavailable(err)
			}
			return
		}
		send(200, e)
		return
	case "reviews":
		if err = appendReview(e, body); err != nil {
			if errors.Is(err, errEarlierReview) {
				fail(409, err.Error())
			} else {
				fail(400, err.Error())
			}
			return
		}
	case "metadata":
		patch := obj(body["metadata"])
		if len(patch) == 0 || len(body) != 1 {
			fail(400, "Expected metadata fields")
			return
		}
		for f, v := range patch {
			if !(e.Kind == "Capability" && (f == "stream" || f == "bucket")) && !slices.Contains([]string{"purpose", "guidance", "description", "owner"}, f) {
				fail(400, "Unknown metadata field "+f)
				return
			}
			if _, ok := v.(string); !ok {
				fail(400, "Expected text fields")
				return
			}
			e.Metadata[f] = strings.TrimSpace(str(v))
			project = project || f == "owner"
		}
		if err := validateClassification(e); err != nil {
			fail(400, err.Error())
			return
		}
	case "specification", "validate":
		if action == "specification" && e.Lifecycle["status"] != "Draft" {
			fail(409, "Only drafts can be changed")
			return
		}
		if len(body) != 1 {
			fail(400, "Provide the YAML specification")
			return
		}
		previous := e.Specification
		e.Specification, err = parseDefinition(str(body["yaml"]))
		if err != nil {
			fail(400, err.Error())
			return
		}
		if e.Kind == "Contract" {
			for _, field := range []string{"origins", "selections", "findings", "declarations"} {
				if _, ok := e.Specification[field]; ok {
					fail(400, "Generated composition fields are read-only")
					return
				}
			}
			if concise(e.Specification) {
				if e.Specification["states"] != nil || concise(previous) && !sameSource(previous, obj(e.Specification["baseline"])) {
					fail(400, "Generated states and the agreed baseline are read-only")
					return
				}
			} else if concise(previous) {
				fail(400, "Cannot remove the agreed baseline")
				return
			}
			composed := concise(e.Specification) || previous["declarations"] != nil || e.Specification["states"] != nil
			priorStates := list(authored(previous)["states"])
			for _, row := range list(e.Specification["states"]) {
				if _, legacy := obj(row)["realizations"]; legacy {
					fail(400, "Use implementations")
					return
				}
				if obj(row)["representations"] != nil && !hasLegacyLocations(previous) {
					fail(400, "Use information bindings for physical exceptions")
					return
				}
				if _, provided := obj(row)["providerEvidence"]; provided {
					fail(400, "Provider evidence is generated")
					return
				}
				if _, provided := obj(row)["providerStates"]; provided {
					fail(400, "Pin provider states with requires")
					return
				}
				for _, item := range list(obj(row)["implementations"]) {
					for _, field := range []string{"subjects", "role", "responsibility"} {
						if value, provided := obj(item)[field]; provided {
							if retainedField(priorStates, obj(row), obj(item), field, value) {
								continue
							}
							fail(400, "Use specifies entries with target and optional role instead of "+field)
							return
						}
					}
				}
			}
			if composed {
				e.Specification["declarations"] = e.Specification["states"]
				delete(e.Specification, "states")
				if err = c.resolveComposition(e); err != nil {
					fail(400, err.Error())
					return
				}
			}
		}
		if e.Kind == "Contract" && !concise(e.Specification) && (previous["baseline"] != nil || e.Specification["baseline"] != nil) {
			var pins productionPins
			base := obj(e.Specification["baseline"])
			if base["source"] == "production" && !sameSource(previous, base) {
				seq := number(base["sequence"])
				if seq <= 0 || db.QueryRow(ctx, "SELECT selections FROM atlas_production WHERE sequence=$1", int64(seq)).Scan(&pins) != nil {
					fail(400, "Unknown desired production sequence")
					return
				}
			}
			if err = c.materializeContract(e, previous, pins); err != nil {
				fail(400, err.Error())
				return
			}
		}
		project = true
	}
	if project {
		if _, err = c.projection(); err != nil {
			fail(400, err.Error())
			return
		}
		if _, err = c.workspace(); err != nil {
			fail(400, err.Error())
			return
		}
	}
	if action == "validate" {
		eff, err := c.resolve(key)
		if err != nil {
			fail(400, err.Error())
			return
		}
		if issue := transitionReadiness(c, e); issue != nil {
			if e.Lifecycle["status"] != "Draft" {
				fail(400, issue.Error())
				return
			}
			eff.ReadinessIssue = issue.Error()
		}
		send(200, eff)
		return
	}
	if err = save(ctx, e, project); err != nil {
		if errors.Is(err, stale) {
			fail(409, err.Error())
		} else {
			unavailable(err)
		}
		return
	}
	if legacy {
		send(201, c.blueprintMetadata(e))
		return
	}
	send(200, e)
}

type groupEdit struct {
	Version, From, Input, Group, ExpectedGroup string
	Sequence                                   *int64
}

func updateGroup(ctx context.Context, pin string, edit groupEdit) error {
	c, err := loadCatalog(ctx)
	if err != nil {
		return err
	}
	snap := c["Contract/banking/"+edit.Version]
	if snap == nil || snap.Lifecycle["supersededBy"] != nil || snap.Lifecycle["status"] != "Draft" || edit.Sequence == nil || int64(number(snap.Audit["sequence"])) != *edit.Sequence {
		return stale
	}
	if pin == "p4" {
		for _, item := range list(authored(snap.Specification)["states"]) {
			if obj(item)["id"] != pin {
				continue
			}
			for _, v := range list(obj(item)["bindings"]) {
				b := obj(v)
				props := obj(b["properties"])
				if props["consumerGroup"] != nil && b["from"] == edit.From && b["input"] == edit.Input {
					if props["consumerGroup"] != edit.ExpectedGroup {
						return stale
					}
					props["consumerGroup"] = edit.Group
					if err := c.resolveComposition(snap); err != nil {
						return err
					}
					if _, err := c.projection(); err != nil {
						return err
					}
					return save(ctx, snap, true)
				}
			}
		}
	}
	return fmt.Errorf("unknown settlement snapshot %s", pin)
}
