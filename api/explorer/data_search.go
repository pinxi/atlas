package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"maps"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
)

type searchScope struct {
	Type     string
	Pins     map[string]string
	Contract string
	States   []string
}
type entityFilter struct {
	Kinds                                                                                []string
	Stream, Capability, Status, Owner, Approval, Eligibility, Versions, Key, ExternalRef string
}
type relationshipFilter struct {
	Direction, Relationship, Kind, Key, Name string
	Properties                               map[string]string
}
type dataSearch struct {
	Scope           searchScope
	Text            string
	Entities        entityFilter
	HasRelationship []relationshipFilter
	Trace           struct {
		Steps                         []relationshipFilter
		AllowNonMatchingIntermediates *bool
		RequirePath                   bool
	}
}
type searchResult struct {
	Matches    []string       `json:"matches"`
	Nodes      map[string]doc `json:"nodes"`
	Edges      []Edge         `json:"edges"`
	EdgeScopes [][]string     `json:"edgeScopes,omitempty"`
	Paths      [][]int        `json:"paths"`
	PathScopes [][]string     `json:"pathScopes"`
	Truncated  bool           `json:"truncated"`
}

func dataExplorerAPI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	fail := func(code int, msg string) { w.WriteHeader(code); json.NewEncoder(w).Encode(doc{"error": msg}) }
	var q dataSearch
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&q); err != nil || dec.Decode(new(any)) != io.EOF {
		fail(400, "Invalid search request")
		return
	}
	lock.Lock()
	defer lock.Unlock()
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	catalog, err := loadCatalog(ctx)
	var edges []Edge
	var p *projection
	if err == nil {
		p, err = catalog.projection()
	}
	if err == nil {
		edges, err = graphEdges(ctx, catalog)
	}
	if err != nil {
		log.Print(err)
		dirty = true
		fail(503, "Graph or record store unavailable")
		return
	}
	result, err := q.search(catalog, p.nodes, edges)
	if err != nil {
		fail(400, err.Error())
		return
	}
	json.NewEncoder(w).Encode(result)
}

// Resolve each embedded state independently so common dependencies cannot bridge two states.
type boundary struct {
	root  string
	nodes map[string]bool
}

func (s searchScope) boundaries(c Catalog, nodes map[string]doc, edges []Edge) ([]boundary, error) {
	var roots []string
	switch s.Type {
	case "", "catalog":
		if len(s.Pins) > 0 || s.Contract != "" || len(s.States) > 0 {
			return nil, fmt.Errorf("unexpected catalog scope fields")
		}
		return []boundary{{root: "catalog"}}, nil
	case "platform":
		if len(s.Pins) == 0 || s.Contract != "" || len(s.States) > 0 {
			return nil, fmt.Errorf("select a platform snapshot")
		}
		for id, pin := range s.Pins {
			key := ""
			for _, plan := range c {
				if plan.Kind != "Contract" || plan.Lifecycle["current"] != true || plan.ID != id {
					continue
				}
				for _, row := range list(plan.Specification["states"]) {
					state := obj(row)
					if strings.EqualFold(str(state["id"]), pin) && len(list(state["platforms"])) > 0 {
						key = plan.Key() + "#" + str(state["id"])
					}
				}
			}
			if key == "" {
				return nil, fmt.Errorf("unknown platform state %s/%s", id, pin)
			}
			roots = append(roots, key)
		}
	case "contract":
		plan := c[s.Contract]
		if plan == nil || plan.Kind != "Contract" || len(s.Pins) > 0 {
			return nil, fmt.Errorf("unknown architecture contract")
		}
		for _, st := range list(plan.Specification["states"]) {
			id := str(obj(st)["id"])
			if len(s.States) == 0 || slices.Contains(s.States, id) {
				roots = append(roots, s.Contract+"#"+id)
			}
		}
		if len(roots) == 0 && len(s.States) == 0 && plan.Lifecycle["status"] == "Draft" {
			// An objective-only draft has no architectural dependencies yet.
			return []boundary{{root: s.Contract, nodes: map[string]bool{s.Contract: true}}}, nil
		}
		if len(roots) == 0 || len(s.States) > 0 && len(roots) != len(s.States) {
			return nil, fmt.Errorf("invalid contract state selection")
		}
	default:
		return nil, fmt.Errorf("unknown scope")
	}
	slices.Sort(roots)
	next := map[string][]string{}
	for _, e := range edges {
		if e.Relationship == "DERIVED_FROM" {
			continue
		}
		if k := str(e.Properties["scope"]); k != "" {
			next[k] = append(next[k], e.From, e.To)
			// Follow only the selected external implementation and its pattern.
			// Adding the provider state exposes the connecting REQUIRES edge
			// without pulling unrelated implementations into this scope.
			if pin := str(e.Properties["provider_state"]); pin != "" {
				next[k] = append(next[k], pin, str(e.Properties["provider_blueprint"]))
			}
			continue
		}
		switch e.Relationship {
		case "PERFORMS":
		default:
			next[e.From] = append(next[e.From], e.To)
		}
	}
	// A partial architecture references its subject for identity. Walking all
	// descendants of that subject would reintroduce excluded siblings.
	var result []boundary
	for _, root := range roots {
		contract, id, _ := strings.Cut(root, "#")
		state := contractState(c[contract], id, "")
		bounded := obj(state["boundary"])["coverage"] == "partial"
		allowed := map[string]bool{contract: true}
		todo := []string{root}
		for _, k := range next[contract] {
			if nodes[k]["kind"] != "ArchitectureState" {
				todo = append(todo, k)
			}
		}
		for len(todo) > 0 {
			k := todo[0]
			todo = todo[1:]
			if allowed[k] {
				continue
			}
			allowed[k] = true
			// Incorporated state identities are visible, but their implementations
			// are already materialized under the root scope.
			if k != root && nodes[k]["kind"] == "ArchitectureState" {
				continue
			}
			if (nodes[k]["kind"] == "Application" || nodes[k]["kind"] == "Platform") && (bounded || slices.Contains(refs(state["externalReferences"]), k)) {
				for _, child := range next[k] {
					if nodes[child]["kind"] != "Subsystem" && nodes[child]["kind"] != "Component" && nodes[child]["kind"] != "Application" {
						todo = append(todo, child)
					}
				}
				continue
			}
			todo = append(todo, next[k]...)
		}
		result = append(result, boundary{root, allowed})
	}
	return result, nil
}
func (b boundary) accepts(e Edge) bool {
	scope := str(e.Properties["scope"])
	return b.nodes == nil || (b.nodes[e.From] && b.nodes[e.To] && (scope == "" || b.nodes[scope]))
}
func (f relationshipFilter) follow(k string, e Edge, nodes map[string]doc) string {
	from, to := e.From, e.To
	if f.Direction == "in" {
		from, to = to, from
	}
	if from != k || f.Relationship != "" && f.Relationship != e.Relationship || f.Key != "" && f.Key != to || f.Kind != "" && f.Kind != nodes[to]["kind"] || f.Name != "" && !strings.EqualFold(f.Name, str(nodes[to]["name"])) {
		return ""
	}
	for field, v := range f.Properties {
		if actual, ok := e.Properties[field]; !ok || fmt.Sprint(actual) != v {
			return ""
		}
	}
	return to
}
func versionAfter(a, b string) bool {
	x, y := strings.Split(strings.TrimLeft(a, "SspP"), "."), strings.Split(strings.TrimLeft(b, "SspP"), ".")
	for i := 0; i < min(len(x), len(y)); i++ {
		n, _ := strconv.Atoi(x[i])
		m, _ := strconv.Atoi(y[i])
		if n != m {
			return n > m
		}
	}
	return a > b
}

func (f entityFilter) matches(n, metadata doc, classes []doc, text string) bool {
	if f.ExternalRef != "" && n["externalRef"] != f.ExternalRef || f.Key != "" && f.Key != n["key"] || len(f.Kinds) > 0 && !slices.Contains(f.Kinds, str(n["kind"])) || f.Status != "" && f.Status != n["status"] || f.Versions == "published" && n["status"] != "Published" || f.Owner != "" && f.Owner != n["owner"] && f.Owner != metadata["owner"] {
		return false
	}
	classified := f.Stream == "" && f.Capability == ""
	fields := []string{str(n["name"]), str(n["key"]), str(n["owner"]), str(n["status"]), str(n["externalRef"])}
	if !strings.Contains(str(n["key"]), "#") {
		fields = append(fields, str(metadata["description"]), str(metadata["purpose"]))
	}
	for _, v := range classes {
		if (f.Stream == "" || v["stream"] == f.Stream) && (f.Capability == "" || v["capability"] == f.Capability) {
			classified = true
		}
		fields = append(fields, str(v["stream"]), str(v["bucket"]), str(v["name"]))
	}
	return classified && strings.Contains(strings.ToLower(strings.Join(fields, " ")), text)
}

func (q dataSearch) search(c Catalog, nodes map[string]doc, edges []Edge) (*searchResult, error) {
	f := q.Entities
	if len(q.Trace.Steps) > 6 || len(q.HasRelationship) > 16 || q.Trace.RequirePath && len(q.Trace.Steps) == 0 {
		return nil, fmt.Errorf("choose up to six trace steps and sixteen conditions")
	}
	if !slices.Contains([]string{"", "all", "latest", "published", "active"}, f.Versions) {
		return nil, fmt.Errorf("invalid revision filter")
	}
	for _, step := range slices.Concat(q.Trace.Steps, q.HasRelationship) {
		if step.Direction != "in" && step.Direction != "out" {
			return nil, fmt.Errorf("invalid direction")
		}
		if step.Relationship != "" && !slices.ContainsFunc(relationshipRules, func(r relationshipRule) bool { return r.verb == step.Relationship }) {
			return nil, fmt.Errorf("unknown relationship")
		}
	}
	scopes, err := q.Scope.boundaries(c, nodes, edges)
	if err != nil {
		return nil, err
	}
	out := &searchResult{Nodes: map[string]doc{}, Matches: []string{}, Edges: []Edge{}, Paths: [][]int{}, PathScopes: [][]string{}}
	latest := map[string]string{}
	for k, node := range nodes {
		if !slices.ContainsFunc(scopes, func(b boundary) bool { return b.nodes == nil || b.nodes[k] }) {
			continue
		}
		parent, _, _ := strings.Cut(k, "#")
		e := c[parent]
		n := doc{"key": k, "name": node["name"], "kind": node["kind"], "version": ""}
		out.Nodes[k] = n
		if e == nil {
			continue
		}
		n["version"] = e.Version
		n["status"] = e.Lifecycle["status"]
		n["current"] = e.Lifecycle["current"] == true && e.Lifecycle["supersededBy"] == nil
		n["supersededBy"] = e.Lifecycle["supersededBy"]
		n["icon"] = str(e.Metadata["icon"])
		n["owner"] = str(e.Metadata["owner"])
		if n["owner"] == "" {
			n["owner"] = str(obj(e.Metadata["ownership"])["technical"])
		}
		if n["owner"] == "" && n["kind"] == "Contract" && activeRevision(e) {
			n["owner"] = "Owner unconfirmed"
		}
		if n["kind"] == "Implementation" {
			_, local, _ := strings.Cut(k, "#")
			state, id, _ := strings.Cut(local, "/")
			for _, v := range list(contractState(e, state, "")["implementations"]) {
				row := obj(v)
				if row["id"] == id {
					ref := obj(row["externalRef"])
					if ref != nil {
						n["externalRef"] = str(ref["system"]) + "/" + str(ref["id"])
					}
					n["icon"] = str(c[str(row["blueprint"])].Metadata["icon"])
					break
				}
			}
		}
		id := e.Kind + "/" + e.ID
		if latest[id] == "" || versionAfter(e.Version, latest[id]) {
			latest[id] = e.Version
		}
	}
	for _, e := range edges {
		if scopes[0].nodes == nil {
			out.Edges = append(out.Edges, e)
			continue
		}
		var roots []string
		for _, b := range scopes {
			if b.accepts(e) {
				roots = append(roots, b.root)
			}
		}
		if len(roots) > 0 {
			out.Edges = append(out.Edges, e)
			out.EdgeScopes = append(out.EdgeScopes, roots)
		}
	}
	text := strings.ToLower(strings.TrimSpace(q.Text))
	candidates := map[string]bool{}
	for k, n := range out.Nodes {
		// Default results count stored revisions. Graph-only kinds are opt-in.
		if c[k] == nil && f.Key == "" && f.ExternalRef == "" && len(f.Kinds) == 0 {
			continue
		}
		parent, _, _ := strings.Cut(k, "#")
		e := c[parent]
		if e == nil {
			// Stable identities have neither a revision nor governance.
			if n["kind"] == "Identity" && f.Approval == "" && f.Eligibility == "" && f.Versions != "latest" && f.Versions != "active" && f.matches(n, nil, nil, text) {
				candidates[k] = true
			}
			continue
		}
		if f.Versions == "active" && !activeRevision(e) {
			continue
		}
		var classes []doc
		for _, v := range c.classifications(k) {
			if out.Nodes[str(v["ref"])] != nil {
				classes = append(classes, v)
			}
		}
		if len(classes) > 0 {
			n["classifications"] = classes
		}
		if f.Versions == "latest" && latest[e.Kind+"/"+e.ID] != e.Version || !f.matches(n, e.Metadata, classes, text) {
			continue
		}
		if f.Approval != "" || f.Eligibility != "" {
			g := eligibility(c, edges, parent)
			if f.Approval != "" && !strings.EqualFold(f.Approval, str(g["approvalStatus"])) {
				continue
			}
			if f.Eligibility != "" {
				state := "ineligible"
				if g["eligible"] == true {
					state = "eligible"
				}
				if !strings.EqualFold(f.Eligibility, state) {
					continue
				}
			}
		}
		candidates[k] = true
	}
	keys := slices.Sorted(maps.Keys(candidates))
	match := map[string]bool{}
	paths := map[string]int{}
	budget := 100000
	for _, b := range scopes {
		adjacency := map[string][]int{}
		for i, e := range out.Edges {
			if b.accepts(e) {
				adjacency[e.From] = append(adjacency[e.From], i)
				adjacency[e.To] = append(adjacency[e.To], i)
			}
		}
		// Evaluate a conjunction against one State at a time, even for
		// catalog-wide searches. The empty witness denotes unscoped facts.
		passing := map[string][]string{}
		for _, k := range keys {
			if b.nodes != nil && !b.nodes[k] {
				continue
			}
			witnesses := []string{""}
			if len(q.HasRelationship) > 0 {
				for _, idx := range adjacency[k] {
					scope := str(out.Edges[idx].Properties["scope"])
					if !slices.Contains(witnesses, scope) {
						witnesses = append(witnesses, scope)
					}
				}
			}
			for _, w := range witnesses {
				ok := true
				for _, cond := range q.HasRelationship {
					if !slices.ContainsFunc(adjacency[k], func(i int) bool {
						edge := out.Edges[i]
						scope := str(edge.Properties["scope"])
						return (scope == "" || scope == w) && cond.follow(k, edge, nodes) != ""
					}) {
						ok = false
						break
					}
				}
				if ok {
					passing[k] = append(passing[k], w)
					if w == "" {
						break
					}
				}
			}
		}
		for _, start := range keys {
			if len(passing[start]) == 0 {
				continue
			}
			if !q.Trace.RequirePath {
				match[start] = true
			}
			if len(q.Trace.Steps) == 0 {
				continue
			}
			seen := map[string]bool{start: true}
			var walk func(string, []int, string)
			walk = func(from string, path []int, scope string) {
				step := q.Trace.Steps[len(path)]
				for _, i := range adjacency[from] {
					budget--
					if budget < 0 {
						out.Truncated = true
						return
					}
					edge := out.Edges[i]
					nextScope := scope
					if constraint := str(edge.Properties["scope"]); constraint != "" {
						if scope != "" && constraint != scope {
							continue
						}
						nextScope = constraint
					}
					to := step.follow(from, edge, nodes)
					if to == "" || seen[to] {
						continue
					}
					p := append(path, i)
					if len(p) < len(q.Trace.Steps) {
						seen[to] = true
						if v := q.Trace.AllowNonMatchingIntermediates; v != nil && !*v {
							for _, w := range passing[to] {
								if w == "" {
									walk(to, p, nextScope)
								} else if nextScope == "" || w == nextScope {
									walk(to, p, w)
								}
							}
						} else {
							walk(to, p, nextScope)
						}
						delete(seen, to)
						continue
					}
					match[start] = true
					id := fmt.Sprint(p)
					idx, ok := paths[id]
					if !ok {
						if len(out.Paths) >= 1000 {
							out.Truncated = true
							continue
						}
						idx = len(out.Paths)
						paths[id] = idx
						out.Paths = append(out.Paths, slices.Clone(p))
						out.PathScopes = append(out.PathScopes, []string{})
					}
					root := b.root
					if nextScope != "" {
						root = nextScope
					}
					out.PathScopes[idx] = append(out.PathScopes[idx], root)
				}
			}
			for _, scope := range passing[start] {
				walk(start, nil, scope)
			}
		}
	}
	if budget < 0 && q.Trace.RequirePath {
		return nil, fmt.Errorf("trace limit reached, narrow scope before requiring paths")
	}
	for _, k := range keys {
		if match[k] {
			out.Matches = append(out.Matches, k)
		}
	}
	return out, nil
}
