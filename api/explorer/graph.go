package main

import (
	"context"
	"fmt"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
	"maps"
	"slices"
	"strings"
)

var driver neo4j.DriverWithContext

func (w *workspace) project(ctx context.Context) error {
	p, err := w.Catalog.projection()
	if err != nil {
		return err
	}
	nodes := p.nodes
	edges := map[string][]doc{}
	for _, e := range p.edges {
		edges[e.Relationship] = append(edges[e.Relationship], doc{"src": e.From, "dst": e.To, "props": e.Properties})
	}
	session := driver.NewSession(ctx, neo4j.SessionConfig{})
	defer session.Close(ctx)
	tx, err := session.BeginTransaction(ctx)
	if err != nil {
		return err
	}
	defer tx.Close(ctx)
	run := func(q string, args doc) error {
		result, e := tx.Run(ctx, q, args)
		if e != nil {
			return e
		}
		_, e = result.Consume(ctx)
		return e
	}
	if err = run("MATCH (n:Explorer) DETACH DELETE n", nil); err != nil {
		return err
	}
	batch := []doc{}
	for _, id := range slices.Sorted(maps.Keys(nodes)) {
		n := nodes[id]
		batch = append(batch, n)
	}
	if err = run("UNWIND $batch AS x CREATE (n:Explorer) SET n += x", doc{"batch": batch}); err != nil {
		return err
	}
	for _, rel := range slices.Sorted(maps.Keys(edges)) {
		rows := edges[rel]
		for _, row := range rows {
			if nodes[row["src"].(string)] == nil || nodes[row["dst"].(string)] == nil {
				return fmt.Errorf("dangling %s %v", rel, row)
			}
		}
		if err = run("UNWIND $rows AS x MATCH (a:Explorer {id:x.src}), (b:Explorer {id:x.dst}) CREATE (a)-[r:"+rel+"]->(b) SET r += x.props", doc{"rows": rows}); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// Derived exchanges are evidence paths, not additional persisted assertions.
func (c Catalog) relationships(key string, edges []Edge, scope string) []Edge {
	out := []Edge{}
	match := func(s string) bool {
		return s == key || strings.HasPrefix(s, key+"#") || (strings.Contains(key, "#") && strings.HasPrefix(s, key+"/"))
	}
	accept := func(e Edge) {
		s := str(e.Properties["scope"])
		if scope != "" && s != "" && s != scope {
			return
		}
		if match(e.From) || match(e.To) || match(s) {
			out = append(out, e)
		}
	}
	// A shared Workflow can be selected with different Application revisions.
	// Keep each performer with its state. A map keyed only by Step loses pins.
	performers := map[string][]Edge{}
	groups := map[string]string{}
	platforms := map[string][]string{}
	selections := map[string][]string{}
	for _, edge := range edges {
		accept(edge)
		switch edge.Relationship {
		case "PERFORMS":
			performers[edge.To] = append(performers[edge.To], edge)
		case "SPECIFIES":
			if strings.HasPrefix(edge.To, "Platform/") {
				platforms[edge.From] = append(platforms[edge.From], edge.To)
			}
			if strings.HasPrefix(edge.To, "Application/") && strings.Contains(edge.To, "#") {
				selections[edge.To] = append(selections[edge.To], str(edge.Properties["scope"]))
			}
		case "INCLUDES":
			if strings.Contains(edge.From, "#subsystem/") {
				groups[edge.To] = edge.From
			}
		}
	}
	for _, edge := range edges {
		if edge.Relationship != "PRODUCES" && edge.Relationship != "CONSUMES" {
			continue
		}
		rollup := func(actor, state string) {
			if scope != "" && state != scope {
				return
			}
			app, _, _ := strings.Cut(actor, "#")
			emit := func(from string) {
				if from == "" || from == edge.From {
					return
				}
				accept(Edge{From: from, Relationship: edge.Relationship, To: edge.To, Properties: doc{"scope": state, "derived": true, "evidence": edge.From, "performer": actor}})
			}
			emit(actor)
			emit(groups[actor])
			emit(app)
			// Never attribute external participants to the platform owning this state.
			for _, platform := range platforms[state] {
				if slices.Contains(refs(c[platform].Specification["includes"]), app) {
					emit(platform)
				}
			}
		}
		if strings.HasPrefix(edge.From, "Workflow/") {
			for _, actor := range performers[edge.From] {
				rollup(actor.From, str(actor.Properties["scope"]))
			}
		} else if state := str(edge.Properties["scope"]); state != "" {
			rollup(edge.From, state)
		} else {
			rollup(edge.From, "")
			seen := map[string]bool{}
			for _, subject := range []string{edge.From, groups[edge.From]} {
				for _, state := range selections[subject] {
					if !seen[state] {
						seen[state] = true
						rollup(edge.From, state)
					}
				}
			}
		}
	}
	return out
}
