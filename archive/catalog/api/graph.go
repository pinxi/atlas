package main

import (
	"errors"
	"github.com/jackc/pgx/v5"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
	"log"
	"slices"
	"sync"
	"time"
)

var driver neo4j.DriverWithContext
var projectionLock sync.RWMutex
var duration float64
var unavailable = errors.New("projection unavailable or catching up")

func cypher(q string, p Doc) ([][]any, error) {
	s := driver.NewSession(ctx, neo4j.SessionConfig{})
	defer s.Close(ctx)
	r, err := s.Run(ctx, q, p)
	if err != nil {
		return nil, err
	}
	var data [][]any
	for r.Next(ctx) {
		data = append(data, r.Record().Values)
	}
	return data, r.Err()
}
func status() (int64, int64, error) {
	var seq, cp int64
	err := db.QueryRow(ctx, "SELECT ("+head+"),checkpoint FROM projection").Scan(&seq, &cp)
	return seq, cp, err
}
func project() error {
	projectionLock.Lock()
	defer projectionLock.Unlock()
	seq, cp, err := status()
	if err != nil {
		return err
	}
	if cp >= 0 {
		m, err := cypher("MATCH (m:CatalogCheckpoint {name:'catalog'}) RETURN m.seq", nil)
		if err != nil {
			return err
		}
		if len(m) != 1 || m[0][0].(int64) < cp {
			if _, err = db.Exec(ctx, "UPDATE projection SET checkpoint=-1"); err != nil {
				return err
			}
			cp = -1
		} else if cp == seq && m[0][0] == seq {
			return nil
		}
	}
	start := time.Now()
	if cp < 0 {
		for _, q := range []string{"CREATE INDEX ON :Revision(id)", "MATCH (n:Revision) DETACH DELETE n"} {
			if _, err = cypher(q, nil); err != nil {
				return err
			}
		}
	}
	rows, err := db.Query(ctx, `SELECT id,body->>'label' AS label,body->>'type' AS type,coalesce(body->>'unit','') AS unit,coalesce(body->>'owner','') AS owner,body->>'version' AS version,coalesce(body->>'icon','') AS icon FROM revisions WHERE id IN (SELECT unnest(ids) FROM outbox WHERE seq>$1 AND seq<=$2)`, cp, seq)
	if err != nil {
		return err
	}
	nodes, err := pgx.CollectRows(rows, pgx.RowToMap)
	if err != nil {
		return err
	}
	ids := make([]string, len(nodes))
	for i, n := range nodes {
		ids[i] = str(n["id"])
	}
	for batch := range slices.Chunk(nodes, 1500) {
		if _, err = cypher("UNWIND $batch AS x MERGE (n:Revision {id:x.id}) SET n += x", Doc{"batch": batch}); err != nil {
			return err
		}
	}
	if cp >= 0 {
		for batch := range slices.Chunk(ids, 1500) {
			if _, err = cypher("UNWIND $batch AS id MATCH (n:Revision {id:id})-[e]->() DELETE e", Doc{"batch": batch}); err != nil {
				return err
			}
		}
	}
	rows, err = db.Query(ctx, "SELECT id,source,target,kind,label,usage AS propagate,properties::text AS properties FROM relationships WHERE source=ANY($1)", ids)
	if err != nil {
		return err
	}
	links, err := pgx.CollectRows(rows, pgx.RowToMap)
	if err != nil {
		return err
	}
	groups := map[string][]map[string]any{}
	for _, e := range links {
		kind := str(e["kind"])
		if _, ok := vocabulary[kind]; !ok {
			return errors.New("unregistered relationship " + kind)
		}
		groups[kind] = append(groups[kind], e)
	}
	for kind, group := range groups {
		for batch := range slices.Chunk(group, 2000) {
			if _, err = cypher("UNWIND $batch AS x MATCH (a:Revision {id:x.source}), (b:Revision {id:x.target}) CREATE (a)-[e:"+kind+"]->(b) SET e += x", Doc{"batch": batch}); err != nil {
				return err
			}
		}
	}
	var totalNodes, totalLinks int64
	if err = db.QueryRow(ctx, "SELECT (SELECT count(*) FROM revisions),(SELECT count(*) FROM relationships)").Scan(&totalNodes, &totalLinks); err != nil {
		return err
	}
	actual, err := cypher(countQuery, nil)
	if err != nil {
		return err
	}
	if len(actual) != 1 || actual[0][0] != totalNodes || actual[0][1] != totalLinks {
		if latest, _, err := status(); err == nil && latest == seq {
			if _, err = db.Exec(ctx, "UPDATE projection SET checkpoint=-1"); err != nil {
				return err
			}
		}
		return errors.New("projection count mismatch, retrying")
	}
	if _, err = cypher("MERGE (m:CatalogCheckpoint {name:'catalog'}) SET m.seq=$seq", Doc{"seq": seq}); err != nil {
		return err
	}
	_, err = db.Exec(ctx, "UPDATE projection SET checkpoint=$1", seq)
	duration = time.Since(start).Seconds()
	log.Printf("projection %d: %d nodes, %d edges in %.3fs", seq, len(nodes), len(links), duration)
	return err
}
func worker() {
	for {
		if err := project(); err != nil {
			log.Print(err)
			time.Sleep(time.Second)
		}
		time.Sleep(300 * time.Millisecond)
	}
}

const countQuery = "MATCH (n:Revision) WITH count(n) AS total MATCH (:Revision)-[e]->() RETURN total,count(e)"

func graphRead(op, id string, offset int) (Doc, error) {
	seq, cp, err := status()
	if err != nil {
		return nil, err
	}
	health := Doc{"lag": seq - cp, "ready": false, "seq": seq}
	if seq != cp {
		if op == "health" {
			return health, nil
		}
		return nil, unavailable
	}
	projectionLock.RLock()
	defer projectionLock.RUnlock()
	m, err := cypher("MATCH (m:CatalogCheckpoint {name:'catalog'}) RETURN m.seq", nil)
	if err != nil || len(m) != 1 || m[0][0] != seq {
		if op == "health" {
			return health, nil
		}
		return nil, unavailable
	}
	switch op {
	case "health":
		health["ready"] = true
		health["projectionSeconds"] = duration
		return health, nil
	case "counts":
		var n, e int
		if err = db.QueryRow(ctx, "SELECT (SELECT count(*) FROM revisions),(SELECT count(*) FROM relationships)").Scan(&n, &e); err != nil {
			return nil, err
		}
		data, err := cypher(countQuery, nil)
		if err != nil {
			return nil, err
		}
		return Doc{"postgres": []int{n, e}, "graph": data[0], "projectionSeconds": duration}, nil
	case "impact":
		found, err := cypher("MATCH (n:Revision {id:$id}) RETURN n.id", Doc{"id": id})
		if err != nil || len(found) == 0 {
			return nil, unavailable
		}
		data, err := cypher(`MATCH p=(n:Revision {id:$id})<-[r*BFS 1..8 (e, v | e.propagate = true)]-(c) WHERE c.type <> 'Component' RETURN [x IN nodes(p) | x.id] LIMIT 201`, Doc{"id": id})
		if err != nil {
			return nil, err
		}
		paths := []any{}
		for _, row := range data[:min(200, len(data))] {
			paths = append(paths, row[0])
		}
		return Doc{"paths": paths, "truncated": len(data) > 200}, nil
	case "topology":
		q := "MATCH (n:Revision) RETURN n.id,n.label,n.type,n.unit,n.owner,n.version,n.icon"
		keys := []string{"id", "label", "type", "unit", "owner", "version", "icon"}
		if id == "edges" {
			q = "MATCH (:Revision)-[e]->() RETURN e.id,e.kind,e.source,e.target,e.label,e.properties"
			keys = []string{"id", "type", "source", "target", "label", "properties"}
		}
		rows, err := cypher(q+" SKIP $offset LIMIT 5000", Doc{"offset": int64(offset)})
		if err != nil {
			return nil, err
		}
		items := []Doc{}
		for _, row := range rows {
			d := Doc{}
			for i, k := range keys {
				d[k] = row[i]
			}
			if id != "edges" {
				d["layer"] = layer(str(d["type"]))
			}
			items = append(items, d)
		}
		return Doc{"items": items, "seq": seq}, nil
	}
	return nil, errors.New("unknown graph request")
}
