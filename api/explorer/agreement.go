package main

import (
	"fmt"
	"slices"
	"strings"
)

type agreementRelation struct{ Type, From, To, Input string }
type agreementMapping struct {
	ID, Disposition, Subject, FromState, ToState string
	Relationship                                 *agreementRelation
	From, To                                     []string
}
type agreementSpec struct {
	Specifies                     []string
	Options                       doc
	Baseline, Target              doc
	States, Declarations          []doc
	Origins, Selections, Findings doc
	Comparisons                   []struct{ From, To, Name, Description string }
	Scope                         struct {
		Objective    string
		Capabilities []struct{ Capability, Intent string }
		Exclusions   []struct{ ID, Subject, Description string }
	}
	Mappings     []agreementMapping
	Dependencies []struct{ ID, Subject, Description, Owner string }
	Assumptions  []struct {
		ID, Description string
		Affects         []string
	}
	Constraints []struct{ ID, Description string }
	Risks       []struct {
		ID, Description, Impact, Mitigation string
		Affects                             []string
	}
	Requirements []struct {
		ID, Category, Intent, Description, RecoveryFor string
		Mappings, Constraints, Options                 []string
		AcceptanceCriteria                             []struct {
			ID, Description string
			Measurement     *struct {
				Metric, Operator, Unit string
				Value                  *float64
			}
		}
	}
	Testing []struct {
		ID, Category, Description string
		Criteria                  []string
	}
	EvidenceRequirements []struct {
		ID, Classification, Issuer string
		Tests, Criteria            []string
	}
	ApprovalRequirements []struct {
		ID, Domain, Purpose, Authority, Scope string
		Criteria, Requirements                []string
	}
}

// Clause references stay local to this agreement revision.
type clauseIDs map[string]string

func (ids clauseIDs) add(id, kind string) error {
	if !token.MatchString(id) || ids[id] != "" {
		return fmt.Errorf("invalid or duplicate %s ID %q", kind, id)
	}
	ids[id] = kind
	return nil
}
func (ids clauseIDs) check(owner, kind string, links []string) error {
	for i, id := range links {
		if ids[id] != kind || slices.Contains(links[:i], id) {
			return fmt.Errorf("%s: invalid or duplicate %s reference %q", owner, kind, id)
		}
	}
	return nil
}

// Compare logical endpoints so an implementation can change without repeating
// its pins in a mapping. Scope and the input distinguish binding occurrences.
func (c Catalog) relationCount(state *Entity, r agreementRelation) int {
	field := map[string]string{"BINDS_TO": "bindings", "CONNECTS_TO": "connectivity"}[r.Type]
	if field == "" {
		return 0
	}
	matches := func(id, ref string) bool {
		if id == ref {
			return true
		}
		for _, x := range list(state.Specification["implementations"]) {
			if obj(x)["id"] == id {
				return slices.Contains(refs(obj(x)["subjects"]), ref)
			}
		}
		return false
	}
	n := 0
	for _, row := range list(state.Specification[field]) {
		b := obj(row)
		if matches(str(b["from"]), r.From) && matches(str(b["to"]), r.To) && str(b["input"]) == r.Input {
			n++
		}
	}
	return n
}
func (c Catalog) inBoundary(state *Entity, key string) bool {
	s := state.Specification
	if slices.Contains(refs(s["workflows"]), key) || slices.Contains(refs(s["platforms"]), key) {
		return true
	}
	apps, err := c.stateSubjects(s)
	if err != nil {
		return false
	}
	if slices.Contains(refs(s["externalReferences"]), key) {
		return false
	}
	for _, k := range apps {
		if k == key {
			return true
		}
	}
	if key == "" {
		return false
	}
	if obj(s["boundary"])["coverage"] == "partial" {
		return slices.Contains(refs(obj(s["boundary"])["subjects"]), key)
	}
	for _, row := range list(s["implementations"]) {
		if slices.Contains(refs(obj(row)["subjects"]), key) || obj(row)["id"] == key {
			return true
		}
	}
	return false
}
func (c Catalog) checkMapping(m agreementMapping, before, after *Entity, excluded map[string]bool) error {
	invalid := func(why string) error { return fmt.Errorf("mapping %s: %s", m.ID, why) }
	if !slices.Contains(strings.Fields("retain migrate modernize replace introduce retire"), m.Disposition) {
		return invalid("invalid disposition")
	}
	expected := func(a, b int) bool {
		switch m.Disposition {
		case "retire":
			return a == 1 && b == 0
		case "introduce":
			return a == 0 && b == 1
		case "retain":
			return a == 1 && b == 1
		default:
			return a > 0 && b > 0 && (a == 1 || b == 1)
		}
	}
	if m.Relationship != nil {
		a, b := c.relationCount(before, *m.Relationship), c.relationCount(after, *m.Relationship)
		if m.Subject != "" || m.From != nil || m.To != nil || a > 1 || b > 1 || !expected(a, b) {
			return invalid("expected an unambiguous relationship in the applicable states")
		}
		return nil
	}
	if m.Subject != "" {
		if m.From != nil || m.To != nil {
			return invalid("choose subject or explicit endpoints")
		}
		if c.inBoundary(before, m.Subject) {
			m.From = []string{m.Subject}
		}
		if c.inBoundary(after, m.Subject) {
			m.To = []string{m.Subject}
		}
	}
	if !expected(len(m.From), len(m.To)) {
		return invalid("endpoints do not match disposition")
	}
	for _, side := range []struct {
		state *Entity
		keys  []string
	}{{before, m.From}, {after, m.To}} {
		for i, key := range side.keys {
			root, _, _ := strings.Cut(key, "#")
			if !c.inBoundary(side.state, key) || excluded[key] || excluded[root] || slices.Contains(side.keys[:i], key) {
				return invalid("excluded, duplicate or out-of-bound subject " + key)
			}
		}
	}
	return nil
}

func (c Catalog) projectContract(e *Entity, p *projection) error {
	var spec agreementSpec
	if err := decode(e.Specification, &spec); err != nil {
		return err
	}
	seq := 0
	target := false
	seen := map[string]bool{}
	ids := clauseIDs{}
	for i, row := range spec.States {
		var state embeddedState
		if err := decode(row, &state); err != nil {
			return err
		}
		if err := ids.add(state.ID, "state"); err != nil {
			return err
		}
		switch {
		case i == 0 && state.Role == "baseline":
		case i > 0 && !target && state.Role == "intermediate":
			seq++
			if state.Sequence != seq {
				return fmt.Errorf("invalid intermediate sequence")
			}

		case i > 0 && !target && state.Role == "target":
			target = true
		case target && state.Role == "alternative":
		default:
			return fmt.Errorf("invalid contract role or order %s", state.Role)
		}
		if state.Role != "intermediate" && state.Sequence != 0 {
			return fmt.Errorf("sequence outside intermediate")
		}
		if state.Decision != "" {
			if !slices.Contains([]string{"proposed", "selected", "rejected"}, state.Decision) {
				return fmt.Errorf("invalid state decision")
			}
		}
	}
	for _, cap := range spec.Scope.Capabilities {
		if seen[cap.Capability] || c[cap.Capability] == nil || c[cap.Capability].Metadata["classification"] != "Business" || !slices.Contains([]string{"preserve", "retire", "introduce", "change"}, cap.Intent) {
			return fmt.Errorf("invalid scope capability or intent %s", cap.Capability)
		}
		seen[cap.Capability] = true
		p.add(e.Key(), "INCLUDES", cap.Capability, doc{"intent": cap.Intent})
	}
	if err := c.projectSubjects(e, p, spec); err != nil {
		return err
	}
	if err := c.projectStates(e, p); err != nil {
		return err
	}
	if !isAgreement(e) {
		for field := range e.Specification {
			if !slices.Contains([]string{"states", "declarations", "origins", "selections", "findings", "comparisons", "specifies", "baseline", "target", "options"}, field) {
				return fmt.Errorf("unexpected contract field %s", field)
			}
		}
		if !target && len(spec.States) != 1 {
			return fmt.Errorf("invalid historical contract")
		}
		return nil
	}
	return validateAgreement(c, e)
}

// Evaluate submission readiness without changing a draft or invalidating
// historical records that predate structured agreements.
func transitionReadiness(c Catalog, e *Entity) error {
	if e.Kind != "Contract" || len(list(e.Specification["states"])) <= 1 {
		return nil
	}
	if len(list(obj(e.Specification["scope"])["capabilities"])) == 0 {
		return fmt.Errorf("transition needs scope with a business capability and intent")
	}
	candidate := *e
	candidate.Lifecycle = doc{"status": "Proposed"}
	return validateAgreement(c, &candidate)
}

func validateAgreement(c Catalog, e *Entity) error {
	var a agreementSpec
	if err := decode(e.Specification, &a); err != nil {
		return err
	}
	ids := clauseIDs{}
	var before, after *Entity
	states := map[string]*Entity{}
	for _, s := range a.States {
		id := str(s["id"])
		if err := ids.add(id, "state"); err != nil {
			return err
		}
		state := &Entity{Kind: "ArchitectureState", ID: id, Version: e.Version, Specification: s}
		states[id] = state
		switch s["role"] {
		case "baseline":
			before = state
		case "target":
			after = state
		}
	}
	complete := e.Lifecycle["status"] != "Draft"
	if (complete || len(a.Mappings) > 0) && (before == nil || after == nil) {
		return fmt.Errorf("agreement needs baseline and target snapshots")
	}
	if strings.TrimSpace(a.Scope.Objective) == "" {
		return fmt.Errorf("missing scope objective")
	}
	validSubject := func(key string) bool {
		if key == "" || c[key] != nil {
			return true
		}
		root, id, _ := strings.Cut(key, "#")
		for _, state := range states {
			apps, _ := c.stateSubjects(state.Specification)
			if app := c[apps[root]]; app != nil {
				field := "components"
				if strings.HasPrefix(id, "subsystem/") {
					field = "subsystems"
					id = strings.TrimPrefix(id, "subsystem/")
				}
				for _, item := range list(app.Specification[field]) {
					if obj(item)["id"] == id {
						return true
					}
				}
			}
		}
		return false
	}
	excluded := map[string]bool{}
	for _, x := range a.Scope.Exclusions {
		if err := ids.add(x.ID, "exclusion"); err != nil {
			return err
		}
		if x.Description == "" || !validSubject(x.Subject) {
			return fmt.Errorf("invalid exclusion %s", x.ID)
		}
		if x.Subject != "" {
			excluded[x.Subject] = true
		}
	}
	mapped := map[string]map[string]bool{}
	for _, m := range a.Mappings {
		if err := ids.add(m.ID, "mapping"); err != nil {
			return err
		}
		from, to := before, after
		if m.FromState != "" || m.ToState != "" {
			from, to = states[m.FromState], states[m.ToState]
			if from == nil || to == nil || from == to {
				return fmt.Errorf("invalid state references for %s", m.ID)
			}
		}
		if err := c.checkMapping(m, from, to, excluded); err != nil {
			return err
		}
		for _, side := range []struct {
			snapshot *Entity
			refs     []string
		}{{from, m.From}, {to, m.To}} {
			id := side.snapshot.Key()
			if mapped[id] == nil {
				mapped[id] = map[string]bool{}
			}
			for _, ref := range side.refs {
				mapped[id][ref] = true
			}
			if m.Subject != "" && c.inBoundary(side.snapshot, m.Subject) {
				mapped[id][m.Subject] = true
			}
		}
	}
	if complete {
		for _, pair := range [][2]*Entity{{before, after}, {after, before}} {
			for _, field := range []string{"applications", "platforms"} {
				for _, ref := range refs(pair[0].Specification[field]) {
					if !slices.Contains(refs(pair[1].Specification[field]), ref) && !mapped[pair[0].Key()][ref] {
						return fmt.Errorf("unmapped subject %s", ref)
					}
				}
			}
		}
	}
	for _, d := range a.Dependencies {
		if err := ids.add(d.ID, "dependency"); err != nil {
			return err
		}
		if d.Description == "" || d.Owner == "" || !validSubject(d.Subject) {
			return fmt.Errorf("invalid dependency %s", d.ID)
		}
	}
	for _, x := range a.Assumptions {
		if err := ids.add(x.ID, "assumption"); err != nil {
			return err
		}
		if x.Description == "" {
			return fmt.Errorf("invalid assumption %s", x.ID)
		}
		if err := ids.check(x.ID, "mapping", x.Affects); err != nil {
			return err
		}
	}
	for _, x := range a.Constraints {
		if err := ids.add(x.ID, "constraint"); err != nil {
			return err
		}
		if x.Description == "" {
			return fmt.Errorf("invalid constraint %s", x.ID)
		}
	}
	for _, x := range a.Risks {
		if err := ids.add(x.ID, "risk"); err != nil {
			return err
		}
		if x.Description == "" || x.Impact == "" || complete && x.Mitigation == "" {
			return fmt.Errorf("invalid risk %s", x.ID)
		}
		if err := ids.check(x.ID, "mapping", x.Affects); err != nil {
			return err
		}
	}
	if complete && (len(a.Mappings) == 0 || len(a.Requirements) == 0) {
		return fmt.Errorf("missing mappings or requirements")
	}
	return a.validateAcceptance(ids, complete)
}

// Require every criterion to have an evidence obligation (directly or
// through a test) and a named acceptance authority before submission.
func (a agreementSpec) validateAcceptance(ids clauseIDs, complete bool) error {
	if err := validateRequirementOptions(a); err != nil {
		return err
	}
	parent := map[string]string{}
	for _, r := range a.Requirements {
		if err := ids.add(r.ID, "requirement"); err != nil {
			return err
		}
		if r.Category == "" || r.Intent == "" || r.Description == "" && len(r.Constraints) == 0 || complete && (len(r.Mappings) == 0 || len(r.AcceptanceCriteria) == 0) {
			return fmt.Errorf("incomplete requirement %s", r.ID)
		}
		if err := ids.check(r.ID, "mapping", r.Mappings); err != nil {
			return err
		}
		if err := ids.check(r.ID, "constraint", r.Constraints); err != nil {
			return err
		}
		for _, criterion := range r.AcceptanceCriteria {
			if err := ids.add(criterion.ID, "criterion"); err != nil {
				return err
			}
			m := criterion.Measurement
			if criterion.Description == "" || m != nil && (m.Metric == "" || m.Operator == "" || m.Value == nil) {
				return fmt.Errorf("invalid criterion %s", criterion.ID)
			}
			parent[criterion.ID] = r.ID
		}
	}
	tests := map[string][]string{}
	for _, t := range a.Testing {
		if err := ids.add(t.ID, "test"); err != nil {
			return err
		}
		if t.Description == "" || t.Category == "" || len(t.Criteria) == 0 {
			return fmt.Errorf("invalid test %s", t.ID)
		}
		if err := ids.check(t.ID, "criterion", t.Criteria); err != nil {
			return err
		}
		tests[t.ID] = t.Criteria
	}
	evidence := map[string]bool{}
	for _, item := range a.EvidenceRequirements {
		if err := ids.add(item.ID, "evidence requirement"); err != nil {
			return err
		}
		if item.Issuer == "" || item.Classification == "" || len(item.Criteria)+len(item.Tests) == 0 {
			return fmt.Errorf("invalid evidence requirement %s", item.ID)
		}
		if err := ids.check(item.ID, "criterion", item.Criteria); err != nil {
			return err
		}
		if err := ids.check(item.ID, "test", item.Tests); err != nil {
			return err
		}
		for _, id := range item.Criteria {
			evidence[id] = true
		}
		for _, id := range item.Tests {
			for _, criterion := range tests[id] {
				evidence[criterion] = true
			}
		}
	}
	accepted := map[string]bool{}
	agreement := false
	for _, p := range a.ApprovalRequirements {
		if err := ids.add(p.ID, "approval requirement"); err != nil {
			return err
		}
		scoped := len(p.Criteria)+len(p.Requirements) > 0
		validScope := p.Scope == "EntireContract" && !scoped || p.Scope == "" && scoped
		if !validScope || !slices.Contains(reviewDomains, p.Domain) || p.Authority == "" || (p.Purpose != "Agreement" && p.Purpose != "Acceptance") {
			return fmt.Errorf("invalid approval requirement %s", p.ID)
		}
		if err := ids.check(p.ID, "criterion", p.Criteria); err != nil {
			return err
		}
		if err := ids.check(p.ID, "requirement", p.Requirements); err != nil {
			return err
		}
		if p.Purpose == "Agreement" {
			agreement = true
			continue
		}
		for criterion, req := range parent {
			if p.Scope == "EntireContract" || slices.Contains(p.Criteria, criterion) || slices.Contains(p.Requirements, req) {
				accepted[criterion] = true
			}
		}
	}
	if complete {
		if !agreement {
			return fmt.Errorf("missing agreement approval requirement")
		}
		for criterion := range parent {
			if !evidence[criterion] || !accepted[criterion] {
				return fmt.Errorf("criterion %s needs evidence and acceptance coverage", criterion)
			}
		}
	}
	return nil
}
