package main

import (
	"encoding/json"
	"maps"
	"slices"
	"testing"
	"time"
)

func TestBankingProviders(t *testing.T) {
	c := sample(t)
	const key = "Contract/banking/2.0.0"
	const stream = "Platform/enterprise-messaging#streaming"
	const kafka = "Contract/enterprise-messaging/1.0.0#p1"
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string]int{"p2": 12, "p3": 14} {
		scope := key + "#" + id
		s := copyState(contractState(c[key], id, ""))
		if got := len(list(s["implementations"])); got != want {
			t.Fatalf("%s inventory %d", id, got)
		}
		if err := c.resolveProviders(s); err != nil {
			t.Fatal(err)
		}
		provider := obj(obj(s["providers"])[stream])
		evidence := obj(obj(provider["exports"])["broker"])
		if evidence["state"] != kafka || evidence["implementation"] != "kafka-cluster" {
			t.Fatalf("provider selection %v", evidence)
		}
		if !slices.ContainsFunc(p.edges, func(e Edge) bool {
			return e.From == scope+"/transaction-topic" && e.Relationship == "BINDS_TO" && e.To == kafka+"/kafka-cluster" && e.Properties["origin"] == "derived"
		}) {
			t.Errorf("no resolved broker binding in %s", scope)
		}
	}
}

func TestProviderResolutionValidation(t *testing.T) {
	c := sample(t)
	state := contractState(c["Contract/banking/2.0.0"], "p2", "")
	src := contractState(c["Contract/enterprise-messaging/1.0.0"], "p1", "")
	src["providerStates"] = []any{"Contract/enterprise-messaging/1.0.0#p1"}
	if c.resolveProviders(state) == nil {
		t.Fatal("accepted provider cycle")
	}
	delete(src, "providerStates")
	one := obj(list(src["implementations"])[0])
	two := copyState(one)
	two["id"] = "kafka-second"
	src["implementations"] = []any{one, two}
	if c.resolveProviders(state) == nil {
		t.Fatal("accepted ambiguous provider")
	}
	one["exports"] = doc{"broker": "broker"}
	if err := c.resolveProviders(state); err != nil {
		t.Fatal(err)
	}
	one["exports"] = doc{"broker": "missing"}
	if c.resolveProviders(state) == nil {
		t.Fatal("accepted missing output")
	}
}

func TestReadImplementationPin(t *testing.T) {
	var pins productionPins
	if err := json.Unmarshal([]byte(`{"api":{"realization":"transaction-api"}}`), &pins); err != nil || pins["api"]["implementation"] != "transaction-api" {
		t.Fatal(err, pins)
	}
}

func TestDraftOrphanAdvisory(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	e.Lifecycle["current"] = false
	e.Lifecycle["status"] = "Draft"
	s := contractState(e, "p2", "")
	s["implementations"] = append(list(s["implementations"]), doc{"id": "unused", "blueprint": "Blueprint/managed-cache/2.0.0"})
	if _, err := c.projection(); err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(acceptanceIssues(e), "p2: orphan implementation unused") {
		t.Fatal("missing orphan finding")
	}
}

func TestProviderProductionUnion(t *testing.T) {
	c := sample(t)
	pins := productionPins{}
	for _, root := range []string{"banking", "enterprise-messaging", "enterprise-integration"} {
		version := "1.0.0"
		if root == "banking" {
			version = "2.0.0"
		}
		e := c["Contract/"+root+"/"+version]
		selection, err := statePins(c, e, contractState(e, "", "baseline"), time.Now())
		if err != nil {
			t.Fatal(err)
		}
		maps.Copy(pins, selection)
	}
	if _, err := validateUnion(c, pins, pins); err != nil {
		t.Fatal(err)
	}
}

func TestProviderEvolution(t *testing.T) {
	c := sample(t)
	consumer := c["Contract/banking/2.0.0"]
	s := contractState(consumer, "p3", "")
	initial := specDigest(consumer)
	agreed := obj(obj(s["providerEvidence"])["Platform/enterprise-messaging#streaming.broker"])
	if agreed["implementation"] != "kafka-cluster" {
		t.Fatalf("selection not frozen: %v", agreed)
	}
	changed := *consumer
	changed.Specification = copyState(consumer.Specification)
	delete(contractState(&changed, "p3", ""), "providerEvidence")
	if initial == specDigest(&changed) {
		t.Fatal("digest excludes frozen evidence")
	}
	provider := c["Contract/enterprise-messaging/1.0.0"]
	baseline := contractState(provider, "p1", "")
	next := copyState(baseline)
	next["id"] = "p2"
	obj(list(next["implementations"])[0])["id"] = "replacement"
	provider.Specification["states"] = append(list(provider.Specification["states"]), next)
	compare := func(pins productionPins) doc {
		t.Helper()
		rows, err := c.providerComparisons(s, pins, provider.Key()+"#p2")
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range rows {
			if r["output"] == "broker" {
				return r
			}
		}
		t.Fatal("missing broker")
		return nil
	}
	if row := compare(nil); row["status"] != "No current selection" || row["proposedStatus"] != "Compatible" {
		t.Fatal(row)
	}
	pins, err := statePins(c, provider, baseline, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if row := compare(pins); row["status"] != "Aligned" {
		t.Fatal(row)
	}
	updated, err := statePins(c, provider, next, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if row := compare(updated); row["status"] != "Compatible" || obj(row["current"])["implementation"] != "replacement" {
		t.Fatal(row)
	}
	// A new Platform revision withdraws the published broker output.
	old := c["Platform/enterprise-messaging/1.0.0"]
	replacement := *old
	replacement.Version = "2.0.0"
	replacement.Specification = copyState(old.Specification)
	delete(obj(list(replacement.Specification["components"])[0]), "interfaces")
	c[replacement.Key()] = &replacement
	next["platforms"] = []any{replacement.Key()}
	if row := compare(updated); row["status"] != "Incompatible" || row["proposedStatus"] != "Incompatible" || row["issue"] == nil {
		t.Fatal(row)
	}
	if specDigest(consumer) != initial || !maps.Equal(agreed, obj(obj(s["providerEvidence"])["Platform/enterprise-messaging#streaming.broker"])) {
		t.Fatal("consumer agreement mutated")
	}
}

func TestProviderEvidenceTamper(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	s := contractState(e, "p3", "")
	s["providerEvidence"] = doc{"forged": true}
	if _, err := c.projection(); err == nil {
		t.Fatal("forged provider evidence accepted")
	}
	delete(e.Specification, "declarations")
	if _, err := c.projection(); err == nil {
		t.Fatal("authored provider evidence accepted")
	}
}
