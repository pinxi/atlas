package main

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
)

// Cardinality applies at the source except for references authored by the
// target (step.performer per state).
type cardinality struct {
	min, max        int // zero maximum is unbounded
	incoming        bool
	requiredWithout string
}

var (
	one         = cardinality{min: 1, max: 1, incoming: false}
	optional    = cardinality{min: 0, max: 1, incoming: false}
	many        = cardinality{min: 0, max: 0, incoming: false}
	some        = cardinality{min: 1, max: 0, incoming: false}
	oneIncoming = cardinality{min: 1, max: 1, incoming: true}
)

type relationshipRule struct {
	source, verb, target string
	size                 cardinality
	field, condition     string
}

func accepts(pattern, kind string, record bool) bool {
	if pattern == "Record" {
		return record
	}
	for option := range strings.SplitSeq(pattern, "|") {
		if option == kind {
			return true
		}
	}
	return false
}

var relationshipRules = []relationshipRule{
	{"Product", "PROVIDES", "Capability", many, "provides", "Explicit technical capabilities. Missing declarations indicate unknown support."},
	{"Blueprint", "INCLUDES", "Product|Blueprint", cardinality{requiredWithout: "SPECIALIZES"}, "includes", "Local IDs identify contributions. Base patterns include at least one Product or Blueprint."},
	{"Blueprint", "SPECIALIZES", "Blueprint", optional, "specializes", "Same family. Combined inheritance and composition must be acyclic."},
	{"Blueprint", "IMPLEMENTS", "Capability", many, "implements", "Explicit technical outcomes with optional contributing inclusion IDs."},
	{"Blueprint", "REQUIRES", "Capability", many, "requires, interfaces.inputs[].requires", "Technical prerequisites, optionally conditional on interface selection."},
	{"Platform", "INCLUDES", "Application", some, "includes", "Exact application pins."},
	{"Application", "COMPRISES", "Component|Subsystem", some, "components, subsystems", "Embedded Components and optional Subsystems."},
	{"Application", "PROVIDES", "Capability", some, "provides", "Business capabilities."},
	{"Component", "PROVIDES", "Capability", many, "provides", "Optional business capabilities."},
	{"Subsystem", "INCLUDES", "Component", some, "components", "Each Component belongs to at most one group."},
	{"Capability", "INCLUDES", "Capability", many, "includes", "Same classification. Acyclic."},
	{"InformationObject", "INCLUDES", "InformationObject", many, "includes", "Acyclic."},
	{"Workflow", "IMPLEMENTS", "Capability", many, "implements", "Business outcomes."},
	{"Workflow", "COMPRISES", "WorkflowStep", some, "steps", "Embedded and ordered."},
	{"Component", "PERFORMS", "WorkflowStep", oneIncoming, "performer", "One performer per step in each selected state."},
	{"WorkflowStep", "REQUIRES", "Capability", many, "requires", "Business prerequisites."},
	{"WorkflowStep", "PRODUCES", "InformationObject", many, "produces", ""},
	{"WorkflowStep", "CONSUMES", "InformationObject", many, "consumes", ""},
	{"WorkflowStep", "TRANSITIONS_TO", "WorkflowStep", many, "transitions", "Local step with optional condition."},
	{"Component", "PRODUCES", "InformationObject", many, "produces, states.direct", "Direct exchanges outside workflows."},
	{"Component", "CONSUMES", "InformationObject", many, "consumes, states.direct", "Direct exchanges outside workflows."},
	{"Contract", "INCLUDES", "Capability", many, "scope.capabilities", "Business capabilities with scope intent."},
	{"Contract", "COMPRISES", "ArchitectureState", many, "states", "Drafts can omit states."},
	{"ArchitectureState", "SPECIFIES", "Application|Platform", some, "applications, platforms", "Direct subject selections."},
	{"ArchitectureState", "INCLUDES", "Workflow", many, "workflows", "Exact Workflow revisions."},
	{"ArchitectureState", "REQUIRES", "Application", many, "externalReferences", "External participant outside change scope."},
	{"ArchitectureState", "COMPRISES", "Realization", many, "realizations", "State-local identity."},
	{"Realization", "REQUIRES", "Blueprint", one, "blueprint", "Concrete Blueprint pin."},
	{"Realization", "SPECIFIES", "Component|Subsystem", many, "subjects", "Selected logical responsibilities."},
	{"Realization", "BINDS_TO", "Realization|Component", many, "bindings", "Named input and output within a state."},
	{"Component", "CONNECTS_TO", "Realization", many, "connectivity", "External port."},
	{"Component", "BINDS_TO", "Realization", many, "bindings", "External port at a partial boundary."},
	{"InformationObject", "BINDS_TO", "Component|Realization", many, "information, representations", "Logical responsibility or physical representation."},
	{"Realization", "CONNECTS_TO", "Realization|Component", many, "connectivity", "State-local endpoints with protocol."},
	{"Record", "REVISION_OF", "Identity", one, "kind+id", "Derived stable identity."},
	{"Record", "DERIVED_FROM", "Record", optional, "provenance.derivedFrom", "Same kind and acyclic."},
}

func ruleFor(source, verb string) *relationshipRule {
	for i := range relationshipRules {
		r := &relationshipRules[i]
		if r.source == source && r.verb == verb {
			return r
		}
	}
	return nil
}

func (s cardinality) allows(count int) bool {
	return count >= s.min && (s.max == 0 || count <= s.max)
}

var schemaFields = map[string]map[string]string{
	"Record":               {"id": "String", "name": "String", "kind": "String", "version": "String", "metadata": "Object", "metadata.ownership": "Object", "lifecycle.current": "Boolean", "lifecycle.support": "String", "lifecycle.status": "String", "governance.reviews": "Evidence[]", "governance.certifications": "Evidence[]", "governance.exceptions": "Evidence[]", "specification": "Object", "provenance.derivedFrom": "Reference", "audit.sequence": "Integer", "audit.updatedAt": "Timestamp", "audit.createdAt": "Timestamp"},
	"Capability":           {"metadata.classification": "Business | Technical", "metadata.stream": "Enum", "metadata.bucket": "Enum"},
	"Blueprint":            {"abstract": "Boolean", "architecture.family": "String", "interfaces.inputs": "Object", "interfaces.outputs": "String[]", "constraints": "Object", "configuration": "Object", "includes": "Object[]", "implements": "Object[]"},
	"InformationObject":    {"classification": "String", "metadata.sensitivity": "String", "schema": "Object"},
	"Component":            {"role": "String", "information": "Object[]"},
	"ArchitectureState":    {"role": "Enum", "boundary.coverage": "Enum", "boundary.subjects": "Reference[]", "bindings": "Object[]", "representations": "Object[]", "connectivity": "Object[]"},
	"Realization":          {"subjects": "Reference[]", "blueprint": "Reference", "configuration": "Object", "externalRef": "Object"},
	"Contract": {"states": "Object[]", "scope": "Object", "requirements": "Object[]", "testing": "Object[]"},
	"Identity":             {"kind": "String", "id": "String"},
}

func dataSchemaAPI(w http.ResponseWriter, r *http.Request) {
	rules := make([][6]string, 0, len(relationshipRules))
	for _, rule := range relationshipRules {
		rules = append(rules, [6]string{rule.source, rule.verb, rule.target, rule.size.label(), rule.field, rule.condition})
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"rules": rules, "fields": schemaFields})
}

func (s cardinality) label() string {
	min := strconv.Itoa(s.min)
	if s.max == 0 {
		return min + "..*"
	}
	if s.min == s.max {
		return min
	}
	return min + ".." + strconv.Itoa(s.max)
}
