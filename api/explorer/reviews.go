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
	tag, err := db.Exec(ctx, `UPDATE atlas_records SET body=$1 WHERE kind=$2 AND id=$3 AND version=$4 AND (body#>>'{audit,sequence}')::bigint=$5`, raw(e), e.Kind, e.ID, e.Version, int64(seq))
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
		switch action {
		case "", "specification":
			var v any = e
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
		if e.Kind == "Contract" && (previous["baseline"] != nil || e.Specification["baseline"] != nil) {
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

func updateGroup(ctx context.Context, pin, group string, expected *string) error {
	c, err := loadCatalog(ctx)
	if err != nil {
		return err
	}
	snap := c["Contract/banking/1.1.0"]
	if snap != nil && snap.Lifecycle["status"] == "Draft" && pin == "p4" {
		for _, item := range list(snap.Specification["states"]) {
			if obj(item)["id"] != pin {
				continue
			}
			for _, v := range list(obj(item)["bindings"]) {
				b := obj(v)
				props := obj(b["properties"])
				if props["consumerGroup"] != nil && b["from"] == "settlement-worker" {
					if expected != nil && props["consumerGroup"] != *expected {
						return stale
					}
					props["consumerGroup"] = group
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
