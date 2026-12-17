package main

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
	"log"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
)

var lock sync.Mutex
var dirty = true
var groupPattern = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")

func readWorkspace(ctx context.Context) (doc, error) {
	w, err := load(ctx)
	if err != nil {
		return nil, err
	}
	if dirty {
		if err = w.project(ctx); err != nil {
			return nil, err
		}
		dirty = false
	}
	session := driver.NewSession(ctx, neo4j.SessionConfig{})
	defer session.Close(ctx)
	result, err := session.Run(ctx, `MATCH (s:Explorer)-[:COMPRISES]->(r:Explorer)-[:REQUIRES]->(bp:Explorer), (r)-[:SPECIFIES]->(c:Explorer)<-[:COMPRISES]-(a:Explorer)
 WHERE s.kind='ArchitectureState' AND a.kind='Application' AND bp.kind='Blueprint'
 RETURN DISTINCT s.id,a.key,c.key,bp.key ORDER BY s.id,a.key,c.key,bp.key`, nil)
	if err != nil {
		return nil, err
	}
	consumers := map[string][]doc{}
	for result.Next(ctx) {
		v := result.Record().Values
		pin := w.stateKeys[v[0].(string)]
		platform, label, _ := strings.Cut(pin, "/")
		if platform != "banking" && platform != "ecommerce" {
			continue
		}
		bp := v[3].(string)
		consumers[bp] = append(consumers[bp], doc{"platform": platform, "pin": label, "app": v[1], "component": v[2]})
	}
	if err = result.Err(); err != nil {
		return nil, err
	}
	if len(consumers) == 0 {
		dirty = true
		return nil, fmt.Errorf("empty projection")
	}
	w.Data["consumers"] = consumers
	if err = w.readActivities(ctx, session); err != nil {
		return nil, err
	}
	return w.Data, nil
}
func serve(res http.ResponseWriter, r *http.Request) {
	res.Header().Set("Content-Type", "application/json")
	res.Header().Set("Cache-Control", "no-store")
	lock.Lock()
	defer lock.Unlock()
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	if r.Method == "PUT" {
		var body struct {
			Group         string
			ExpectedGroup *string
		}
		if json.NewDecoder(http.MaxBytesReader(res, r.Body, 1024)).Decode(&body) != nil || !groupPattern.MatchString(body.Group) {
			http.Error(res, `{"error":"Invalid consumer group"}`, 400)
			return
		}
		if err := updateGroup(ctx, r.PathValue("pin"), body.Group, body.ExpectedGroup); err != nil {
			if err == stale {
				http.Error(res, `{"error":"Settlement group has changed"}`, 409)
				return
			}
			log.Print(err)
			http.Error(res, `{"error":"Could not update snapshot"}`, 404)
			return
		}
	}
	data, err := readWorkspace(ctx)
	if err != nil {
		dirty = true
		log.Print(err)
		http.Error(res, `{"error":"Explorer temporarily unavailable"}`, 503)
		return
	}
	if r.URL.Path == "/api/health" {
		data = doc{"ready": true}
	}
	json.NewEncoder(res).Encode(data)
}
func main() {
	ctx := context.Background()
	var err error
	db, err = pgxpool.New(ctx, "postgres://postgres:localdemo@db/postgres?sslmode=disable")
	if err != nil {
		log.Fatal(err)
	}
	driver, err = neo4j.NewDriverWithContext("bolt://graph:7687", neo4j.NoAuth())
	if err != nil {
		log.Fatal(err)
	}
	if err = initStore(ctx); err != nil {
		log.Fatal(err)
	}
	http.HandleFunc("POST /api/blueprints/{id}/reviews", entityAPI)
	http.HandleFunc("GET /api/entities", entityAPI)
	http.HandleFunc("GET /api/entities/{kind}/{id}/{version}", entityAPI)
	http.HandleFunc("/api/entities/{kind}/{id}/{version}/{action}", entityAPI)
	http.HandleFunc("GET /api/data-explorer/schema", dataSchemaAPI)
	http.HandleFunc("POST /api/data-explorer/search", dataExplorerAPI)
	http.HandleFunc("GET /api/explorer", serve)
	http.HandleFunc("GET /api/health", serve)
	http.HandleFunc("PUT /api/banking/{pin}/consumer-group", serve)
	log.Fatal(http.ListenAndServe(":8000", nil))
}
