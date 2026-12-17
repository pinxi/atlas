package main

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
	"slices"
	"sort"
)

type transition struct {
	To        string `json:"to"`
	Condition string `json:"condition,omitempty"`
}
type step struct {
	ID          string       `json:"id"`
	Name        string       `json:"name"`
	Performer   string       `json:"performer"`
	Requires    []string     `json:"requires"`
	Produces    []string     `json:"produces"`
	Consumes    []string     `json:"consumes"`
	Transitions []transition `json:"transitions"`
	Outcome     string       `json:"outcome,omitempty"`
}
type workflow struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Steps []step `json:"steps"`
}
type information struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Classification string `json:"classification"`
	Binding        string `json:"binding,omitempty"`
	Version        string `json:"version"`
}
type declaration struct {
	Component    string `json:"component"`
	Relationship string `json:"relationship"`
	Object       string `json:"object"`
}
type evidence struct {
	Workflow string `json:"workflow"`
	Step     string `json:"step"`
}
type exchange struct {
	declaration
	Direct   bool       `json:"direct"`
	Evidence []evidence `json:"evidence"`
}
type activity struct {
	Workflows   []workflow    `json:"workflows"`
	Information []information `json:"information"`
	Exchanges   []exchange    `json:"exchanges"`
	direct      []declaration
}

func (w *workspace) resolveActivities() error {
	w.Activities = map[string]*activity{}
	for ref, a := range w.Apps {
		var spec struct {
			Workflows []string
			Direct    []declaration
		}
		if err := json.Unmarshal(w.Data["activities"].(records)[ref], &spec); err != nil {
			return fmt.Errorf("%s: %w", ref, err)
		}
		view := &activity{Workflows: []workflow{}, Information: []information{}, Exchanges: []exchange{}, direct: spec.Direct}
		w.Activities[ref] = view
		parts := map[string]bool{}
		for _, p := range a.Parts {
			parts[p.Key] = true
		}
		seen := map[string]bool{}
		include := func(id string) error {
			if seen[id] {
				return nil
			}
			var info information
			if err := json.Unmarshal(w.Data["information"].(records)[id], &info); err != nil {
				return fmt.Errorf("%s: unknown information %s", ref, id)
			}
			if info.Binding != "" && info.Binding != "Shared MSK" && !parts[info.Binding] {
				return fmt.Errorf("%s: unknown binding %s", ref, info.Binding)
			}
			seen[id] = true
			view.Information = append(view.Information, info)
			return nil
		}
		for _, id := range spec.Workflows {
			var f workflow
			if err := json.Unmarshal(w.Data["workflows"].(records)[id], &f); err != nil {
				return fmt.Errorf("%s: unknown workflow %s", ref, id)
			}
			ids := map[string]bool{}
			for _, s := range f.Steps {
				if s.ID == "" || ids[s.ID] || !parts[s.Performer] {
					return fmt.Errorf("%s/%s: invalid step or performer %s", ref, id, s.ID)
				}
				ids[s.ID] = true
				for _, object := range slices.Concat(s.Produces, s.Consumes) {
					if err := include(object); err != nil {
						return err
					}
				}
			}
			for _, s := range f.Steps {
				for _, t := range s.Transitions {
					if !ids[t.To] {
						return fmt.Errorf("%s/%s: missing transition target %s", ref, id, t.To)
					}
				}
			}
			view.Workflows = append(view.Workflows, f)
		}
		for _, d := range spec.Direct {
			if (d.Relationship != "PRODUCES" && d.Relationship != "CONSUMES") || !parts[d.Component] {
				return fmt.Errorf("%s: invalid declaration %v", ref, d)
			}
			if err := include(d.Object); err != nil {
				return err
			}
		}
	}
	delete(w.Data, "workflows")
	delete(w.Data, "information")
	w.Data["activities"] = w.Activities
	return nil
}

// Group direct and workflow evidence without persisting a second component edge.
func (a *activity) add(d declaration, e evidence) {
	i := slices.IndexFunc(a.Exchanges, func(x exchange) bool { return x.declaration == d })
	if i < 0 {
		i = len(a.Exchanges)
		a.Exchanges = append(a.Exchanges, exchange{declaration: d, Evidence: []evidence{}})
	}
	x := &a.Exchanges[i]
	if e.Workflow == "" {
		x.Direct = true
	} else if !slices.Contains(x.Evidence, e) {
		x.Evidence = append(x.Evidence, e)
	}
}

func (w *workspace) readActivities(ctx context.Context, session neo4j.SessionWithContext) error {
	const q = `MATCH (a:Explorer)-[:INCLUDES]->(f:Explorer)-[:COMPRISES]->(s:Explorer)-[r:PRODUCES|CONSUMES]->(o:Explorer),
 (c:Explorer)-[p:PERFORMS]->(s)
 WHERE a.kind='ArchitectureState' AND a.id IN $scopes AND p.scope=a.id
 RETURN DISTINCT a.id,c.key,type(r),o.key,f.key,s.key ORDER BY a.id,c.key,o.key,f.key,s.key`
	keys := make([]string, 0, len(w.Activities))
	for k := range w.stateKeys {
		keys = append(keys, k)
	}
	rows, err := session.Run(ctx, q, map[string]any{"scopes": keys})
	if err != nil {
		return err
	}
	for rows.Next(ctx) {
		v := rows.Record().Values
		ref := w.stateKeys[v[0].(string)]
		a := w.Activities[ref]
		if a == nil {
			continue
		}
		a.add(declaration{v[1].(string), v[2].(string), v[3].(string)}, evidence{v[4].(string), v[5].(string)})
	}
	if err = rows.Err(); err != nil {
		return err
	}
	for _, a := range w.Activities {
		for _, f := range a.Workflows {
			for _, step := range f.Steps {
				for rel, ids := range map[string][]string{"PRODUCES": step.Produces, "CONSUMES": step.Consumes} {
					for _, id := range ids {
						if !slices.ContainsFunc(a.Exchanges, func(x exchange) bool {
							return x.declaration == (declaration{step.Performer, rel, id}) && slices.Contains(x.Evidence, evidence{f.ID, step.ID})
						}) {
							return fmt.Errorf("missing workflow projection for %s/%s and %s", f.ID, step.ID, id)
						}
					}
				}
			}
		}
		for _, d := range a.direct {
			a.add(d, evidence{})
		}
	}
	delete(w.Data, "objects")
	w.rollup()
	return nil
}

// Project a unique exchange per direction and object at each enclosing level.
// Each origin retains direct and step evidence in its own platform snapshot.
type origin struct {
	App       string `json:"app"`
	Subsystem string `json:"subsystem"`
	exchange
}
type rollup struct {
	Relationship string   `json:"relationship"`
	Object       string   `json:"object"`
	Origins      []origin `json:"origins"`
}

func (w *workspace) rollup() {
	views := map[string][]rollup{}
	for _, s := range w.Scopes {
		scope := s.Platform + "/" + s.Pin
		var apps []string
		for app := range s.Members {
			apps = append(apps, app)
		}
		sort.Strings(apps)
		for _, app := range apps {
			ref := s.Members[app]
			groups := map[string]string{}
			for _, p := range w.Apps[ref].Parts {
				groups[p.Key] = p.Group
			}
			for _, x := range w.Activities[ref].Exchanges {
				group := groups[x.Component]
				for _, id := range []string{scope, scope + "/" + app, scope + "/" + app + "/" + group} {
					i := slices.IndexFunc(views[id], func(row rollup) bool { return row.Relationship == x.Relationship && row.Object == x.Object })
					if i < 0 {
						i = len(views[id])
						views[id] = append(views[id], rollup{Relationship: x.Relationship, Object: x.Object})
					}
					row := &views[id][i]
					row.Origins = append(row.Origins, origin{app, group, x})
				}
			}
		}
	}
	w.Data["exchangeRollups"] = views
}
