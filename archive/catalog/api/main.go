package main

import (
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func request(r *http.Request) (Doc, error) {
	op := strings.TrimPrefix(r.URL.Path, "/api/")
	q := r.URL.Query()
	id := q.Get("id")
	switch op {
	case "impact", "health", "topology", "counts":
		if op == "impact" && q.Get("context") != "" {
			break
		}
		offset, _ := strconv.Atoi(q.Get("offset"))
		return graphRead(op, id, offset)
	case "detail":
		var d Doc
		err := db.QueryRow(ctx, "SELECT body FROM revisions WHERE id=$1", id).Scan(&d)
		return d, err
	case "save", "preview", "scale", "rebuild", "assign":
		if r.Method != "POST" {
			return nil, errors.New("POST required")
		}
		if op == "rebuild" {
			projectionLock.Lock()
			defer projectionLock.Unlock()
			_, err := db.Exec(ctx, "UPDATE projection SET checkpoint=-1")
			return Doc{"queued": true}, err
		}
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(2026)"); err != nil {
		return nil, err
	}
	var seq int64
	if err = tx.QueryRow(ctx, head).Scan(&seq); err != nil {
		return nil, err
	}
	c, err := load(tx)
	if err != nil {
		return nil, err
	}
	show := func(key string) (Doc, error) {
		if c[key] == nil {
			return nil, errors.New("unknown revision " + key)
		}
		d, err := expand(c, key)
		if err != nil {
			return nil, err
		}
		d["record"] = c[key]
		return d, nil
	}
	switch op {
	case "model":
		rows, err := tx.Query(ctx, "SELECT body FROM architecture_contexts ORDER BY id")
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		var views []scope
		for rows.Next() {
			var s scope
			if err = rows.Scan(&s); err != nil {
				return nil, err
			}
			views = append(views, s)
		}
		return Doc{"dictionary": vocabulary, "contexts": views, "seq": seq}, rows.Err()
	case "plan", "impact":
		key := id
		if op == "impact" {
			key = q.Get("context")
		}
		m, err := readScope(tx, key)
		if err != nil {
			return nil, err
		}
		if op == "plan" {
			return m.plan(id)
		}
		return m.impact(c, id, q.Get("context"))
	case "scale":
		d, err := scaleSeed(tx, c)
		if err != nil {
			return nil, err
		}
		return d, tx.Commit(ctx)
	case "catalog", "contracts":
		return readCatalog(tx, c, seq, q.Get("q"))
	case "expand":
		return show(id)
	case "export":
		if c[id] == nil {
			return nil, errors.New("unknown revision")
		}
		return export(c, id)
	case "diff":
		a, err := show(q.Get("from"))
		if err != nil {
			return nil, err
		}
		b, err := show(q.Get("to"))
		return Doc{"before": a, "after": b}, err
	case "preview", "save", "assign":
		var change Change
		if err = json.NewDecoder(r.Body).Decode(&change); err != nil {
			return nil, err
		}
		if seq != change.Seq {
			return nil, conflict
		}
		if op == "assign" {
			if c[id]["type"] != "Snapshot" || q.Get("role") == "" {
				return nil, errors.New("snapshot id and role required")
			}
			if _, err = tx.Exec(ctx, "INSERT INTO roles VALUES($1,$2,$3) ON CONFLICT(contract,role) DO UPDATE SET revision=excluded.revision", c[id]["logical"], q.Get("role"), id); err != nil {
				return nil, err
			}
			if _, err = tx.Exec(ctx, "INSERT INTO outbox(ids) VALUES('{}')"); err != nil {
				return nil, err
			}
			return Doc{"assigned": id}, tx.Commit(ctx)
		}
		key, err := insert(tx, c, change.Records, false)
		if err != nil {
			return nil, err
		}
		result, err := show(key)
		if err != nil {
			return nil, err
		}
		if op == "save" {
			return result, tx.Commit(ctx)
		}
		return result, nil
	}
	return nil, errors.New("unknown endpoint")
}
func serve(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	defer func() {
		if v := recover(); v != nil {
			log.Print(v)
			http.Error(w, `{"error":"invalid record shape"}`, 400)
		}
	}()
	d, err := request(r)
	if err != nil {
		code := 400
		if errors.Is(err, conflict) {
			code = 409
		}
		if errors.Is(err, unavailable) {
			code = 503
		}
		w.WriteHeader(code)
		d = Doc{"error": err.Error()}
	}
	json.NewEncoder(w).Encode(d)
}
func main() {
	var err error
	db, err = pgxpool.New(ctx, "postgres://postgres:localdemo@db/postgres?sslmode=disable")
	if err != nil {
		log.Fatal(err)
	}
	driver, err = neo4j.NewDriverWithContext("bolt://graph:7687", neo4j.NoAuth())
	if err != nil {
		log.Fatal(err)
	}
	for {
		if err = initDB(); err == nil {
			break
		}
		log.Print(err)
		time.Sleep(2 * time.Second)
	}
	go worker()
	log.Fatal(http.ListenAndServe(":8000", http.HandlerFunc(serve)))
}
