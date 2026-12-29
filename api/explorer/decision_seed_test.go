package main

import (
	"bytes"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestDecisionSeed(t *testing.T) {
	catalog := sample(t)
	before := raw(catalog)
	seed := decisionSeed(catalog)
	if !bytes.Equal(before, raw(catalog)) || !reflect.DeepEqual(seed, decisionSeed(catalog)) {
		t.Fatal("seeding must be deterministic and leave the source catalog intact")
	}
	production := seed.Current
	if obj(seed.Contract["lifecycle"])["status"] != "Released" || seed.Sequence != 1 {
		t.Fatal("production must begin with an released baseline")
	}
	for key, selection := range production.Implementations {
		if ref := str(selection["blueprint"]); ref != "" && production.Records[ref] == nil {
			t.Fatalf("unresolved selection %s → %s", key, ref)
		}
	}
	for _, workload := range []string{"Application/orders#api", "Application/orders#reporting"} {
		if production.Bindings[workload+"|hosting"]["to"] != "Application/orders#hosting" || production.Bindings[workload+"|database"] != nil {
			t.Fatalf("expected shared namespace and derived database access for %s", workload)
		}
	}
	for _, ledger := range []string{"Application/orders#ledger", "Application/billing#ledger"} {
		selection := production.Implementations[ledger]
		if selection["provider"] != "Platform/enterprise-database#relational" || selection["allocation"] != "schema" {
			t.Fatalf("missing independent allocation for %s", ledger)
		}
	}
	// A proposed edit cannot mutate another tenant or the original agreement.
	production.Implementations["Application/orders#ledger"]["allocation"] = "database"
	if production.Implementations["Application/billing#ledger"]["allocation"] != "schema" || !reflect.DeepEqual(seed.Contract, decisionSeed(catalog).Contract) {
		t.Fatal("selection leaked across allocations or into the frozen agreement")
	}
	ids := map[string]bool{agreementID(seed.Contract): true}
	for _, example := range decisionExamples() {
		key := agreementID(example)
		if ids[key] {
			t.Fatalf("duplicate contract %s", key)
		}
		ids[key] = true
		definition, err := parseDefinition(render(example))
		if err != nil || !reflect.DeepEqual(example, definition) {
			t.Fatalf("cannot round-trip %s: %v", example["id"], err)
		}
	}
}

func TestDecisionSeedCatalog(t *testing.T) {
	c := sample(t)
	a := decisionSeed(c).Current
	if issues := validateLogicalRecords(a); len(issues) > 0 {
		t.Fatal(issues)
	}
	initial := decisionCatalog(c)
	fixture := decisionFixtureData()
	for key := range obj(fixture["extensions"]) {
		if initial[key] == nil {
			t.Fatalf("extension has no source %s", key)
		}
	}
	for key := range obj(fixture["records"]) {
		if initial[key] != nil {
			t.Fatalf("fixture would overwrite source %s", key)
		}
	}
	for key, e := range c {
		switch e.Kind {
		case "Blueprint":
			spec, err := blueprintSpec(a, key)
			if err != nil || len(list(spec["provides"])) == 0 {
				t.Fatalf("missing Blueprint or capabilities %s: %v", key, err)
			}
		case "Product", "Capability":
			if e.Metadata["classification"] != "Business" && a.Records[e.Kind+"/"+e.ID] == nil {
				t.Fatalf("missing technical definition %s", key)
			}
		}
	}
	for key, record := range a.Records {
		if record["kind"] != "Blueprint" && record["kind"] != "Policy" && record["kind"] != "Contract" && (record["version"] != nil || strings.Count(key, "/") != 1) {
			t.Fatalf("unexpected revision %s", key)
		}
		if record["kind"] == "Information" && bytes.Contains(raw(record), []byte(`"fields"`)) {
			t.Fatalf("field-level schema in %s", key)
		}
	}
	pattern, err := blueprintSpec(a, "Blueprint/regulated-storage/1.3.1")
	if err != nil || !slices.Contains(refs(pattern["provides"]), "Capability/object-bucket") || !slices.Contains(refs(pattern["provides"]), "Capability/immutable-retention") {
		t.Fatal("missing inherited or added storage capabilities")
	}
	if obj(a.logical("Capability/order-management")["operations"])["summary"] == nil || a.Records["Capability/order-processing"] != nil {
		t.Fatal("order workflow must be an operation of one business Capability")
	}
}

func TestDecisionSeedPrefersProductionDefinition(t *testing.T) {
	current := &Entity{Kind: "Product", ID: "sample", Name: "Production", Version: "2.0.0", Specification: doc{}, Lifecycle: doc{"current": true}}
	c := Catalog{current.Key(): current}
	for _, version := range []string{"1.0.0", "3.0.0"} {
		other := &Entity{Kind: "Product", ID: "sample", Name: "Other", Version: version, Specification: doc{}}
		c[other.Key()] = other
	}
	if records := decisionCatalog(c); len(records) != 1 || records["Product/sample"]["name"] != "Production" {
		t.Fatal("a different revision replaced the current Product")
	}
}

func TestDecisionMarketingSite(t *testing.T) {
	history, err := initialDecisions(sample(t))
	if err != nil {
		t.Fatal(err)
	}
	const (
		generator = "Application/marketing#generator"
		origin    = "Application/marketing#origin"
		site      = "Application/marketing#site"
		assets    = "Information/marketing-assets"
		contract  = "Contract/marketing-site/1"
	)
	a := history[len(history)-1].Current
	if history[0].Current.logical(site) != nil || a.Origins["logical:"+site] != contract {
		t.Fatal("the marketing agreement must introduce the site")
	}
	supply := publications(a).supply(informationInput{site, assets, origin})
	if !slices.Equal(supply.publishers, []string{generator}) {
		t.Fatalf("expected generated assets delivered through the origin: %+v", supply)
	}
	// Serving a cold cache must only require the origin, never a running generator.
	for _, edge := range decisionEdges(a) {
		from, to := str(edge["from"]), str(edge["to"])
		if edge["type"] == "BINDS_TO" && (from == generator || from == site) && decisionKind(to) == "Component" {
			if to != origin {
				t.Fatalf("unexpected runtime dependency: %v", edge)
			}
		}
	}
	links := effectiveBindings(a)
	for from, mode := range map[string]string{generator: "write", site: "read"} {
		link := links[from+"|"+origin+"/"+mode]
		if link["to"] != origin || link["access"] != mode || link["origin"] != contract {
			t.Fatalf("missing %s path from %s to static origin: %v", mode, from, link)
		}
	}
	for component, products := range map[string][]string{
		generator: {"Product/nestjs", "Product/aws-fargate"},
		origin:    {"Product/amazon-s3"},
		site:      {"Product/amazon-cloudfront"},
	} {
		for _, product := range products {
			if !slices.Contains(refs(decisionPattern(a, component)["includes"]), product) {
				t.Errorf("%s missing %s", component, product)
			}
		}
	}
	viewer := obj(decisionPattern(a, site)["architecture"])
	block := obj(obj(decisionPattern(a, origin)["configuration"])["publicAccessBlocked"])
	if viewer["ingress"] != "Internet-facing" || viewer["viewerAccess"] != "Anonymous" || block["default"] != true {
		t.Fatal("expect public CloudFront access and a private S3 origin")
	}
}

func TestDecisionSeedProposals(t *testing.T) {
	base := decisionSeed(sample(t)).Current
	for _, example := range decisionExamples() {
		id := str(example["id"])
		t.Run(id, func(t *testing.T) {
			next, changes, issues := proposal(base, base, example)
			switch id {
			case "messaging-subscription-loss":
				if len(issues) != 1 || !strings.Contains(issues[0], "Application/settlement#processor") || !strings.Contains(issues[0], "subscribe") {
					t.Fatalf("expected only Settlement to lose subscription access: %v", issues)
				}
				return
			case "enterprise-database-change":
				if !strings.Contains(strings.Join(issues, " "), "Capability/read-scaling") {
					t.Fatalf("missing provider promise violation: %v", issues)
				}
				return
			case "banking-recovery":
				if !reflect.DeepEqual(next.Implementations["Application/transaction#ledger"], base.Implementations["Application/transaction#ledger"]) || next.Bindings["Application/transaction#ledger-recovery|primary"]["to"] != "Application/transaction#ledger-primary" {
					t.Fatal("recovery must be additive")
				}
			case "market-risk-gpu", "market-risk-memory":
				if obj(example["specification"])["alternativeGroup"] != "market-risk-compute" || next.Bindings["Application/risk#simulation|hosting"]["to"] != "Application/risk#cluster" {
					t.Fatal("risk simulation must stay on dedicated hosting")
				}
			}
			if len(changes) == 0 || len(issues) > 0 {
				t.Fatal(issues)
			}
		})
	}
}

func TestDecisionSeedRiskRequirements(t *testing.T) {
	base := decisionSeed(sample(t)).Current
	gpu := decisionExample("market-risk-gpu")
	impl := obj(list(obj(obj(gpu["specification"])["target"])["bindings"])[0])
	impl["configuration"] = doc{"gpu": false}
	if _, _, issues := proposal(base, base, gpu); !strings.Contains(strings.Join(issues, " "), "Capability/gpu-compute") {
		t.Fatal("loss of GPU capacity must block this selection")
	}
	obj(gpu["specification"])["target"] = doc{"bindings": []any{doc{"from": "Application/risk#api", "to": "Blueprint/kubernetes-workload/1.0.0"}}}
	_, _, issues := proposal(base, base, gpu)
	for _, consumer := range []string{"trading", "sales"} {
		if !slices.ContainsFunc(issues, func(message string) bool {
			return strings.Contains(message, "Application/"+consumer+"#api") && strings.Contains(message, "Capability/private-access")
		}) {
			t.Fatalf("missing private access loss for %s: %v", consumer, issues)
		}
	}
}
