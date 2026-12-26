package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestCompositionInheritance(t *testing.T) {
	var entities []*Entity
	if err := json.Unmarshal(atlas, &entities); err != nil {
		t.Fatal(err)
	}
	c := Catalog{}
	for _, e := range entities {
		c[e.Key()] = e
	}
	for _, e := range entities {
		if err := c.resolveComposition(e); err != nil {
			t.Fatal(e.Key(), err)
		}
	}
	banking := c["Contract/banking/1.0.0"]
	for _, id := range []string{"p2", "p3", "p4"} {
		if findings := list(obj(banking.Specification["findings"])[id]); len(findings) != 0 {
			t.Fatal(id, findings)
		}
	}
	contract := func(id string, states ...any) *Entity {
		e := &Entity{Kind: "Contract", ID: id, Version: "1.0.0", Specification: doc{"declarations": states}}
		c[e.Key()] = e
		return e
	}
	ledger := doc{"id": "ledger", "blueprint": "Blueprint/on-premises-postgresql/1.0.0", "subjects": []any{"Application/transaction#db"}}
	app := contract("ledger-plan", doc{"id": "S2", "role": "baseline", "implementations": []any{ledger}},
		doc{"id": "S3", "role": "target", "basedOn": "S2", "implementations": []any{doc{"id": "ledger", "blueprint": "Blueprint/regional-ha/1.1.2", "configuration": doc{"readers": 1}}}},
		doc{"id": "S4", "role": "alternative", "basedOn": "S3", "remove": doc{"implementations": []any{"ledger"}}})
	p2 := doc{"id": "p2", "role": "baseline", "includes": []any{app.Key() + "#S2"},
		"implementations": []any{doc{"id": "api", "blueprint": "Blueprint/public-api/1.0.0"}},
		"bindings":        []any{doc{"from": "api", "to": "ledger-plan/ledger", "input": "database", "output": "writer"}}}
	p3 := doc{"id": "p3", "role": "target", "basedOn": "p2", "includes": []any{app.Key() + "#S3"}}
	platform := contract("bank-plan", p2, p3)
	if err := c.resolveComposition(platform); err != nil {
		t.Fatal(err)
	}
	spec := platform.Specification
	selection := obj(obj(spec["selections"])["p3"])
	origin := obj(obj(spec["origins"])["p3"])
	if selection[app.ID] != app.Key()+"#S3" || obj(origin["implementations"])["ledger"] != app.Key()+"#S3" || obj(origin["bindings"])["0"] != platform.Key()+"#p2" {
		t.Fatal(selection, origin)
	}
	if len(list(obj(spec["findings"])["p3"])) != 0 {
		t.Fatal(spec["findings"])
	}
	state := contractState(platform, "p3", "")
	if len(list(state["implementations"])) != 2 || obj(list(state["bindings"])[0])["to"] != "ledger" {
		t.Fatal(state)
	}
	if ledger["blueprint"] != "Blueprint/on-premises-postgresql/1.0.0" {
		t.Fatal("mutated declaration")
	}
	proposal := contract("proposal", doc{"id": "before", "basedOn": platform.Key() + "#p3"}, doc{"id": "after", "basedOn": "before", "bindings": []any{doc{"from": "api", "input": "database", "output": "missing"}}})
	if err := c.resolveComposition(proposal); err != nil {
		t.Fatal(err)
	}
	if fs := list(obj(proposal.Specification["findings"])["after"]); len(fs) != 1 || !strings.Contains(str(fs[0]), "missing output") {
		t.Fatal(proposal.Specification)
	}
	p3["includes"] = []any{app.Key() + "#S4"}
	if err := c.resolveComposition(platform); err != nil {
		t.Fatal(err)
	}
	if len(list(contractState(platform, "p3", "")["implementations"])) != 1 || len(list(obj(spec["findings"])["p3"])) != 1 {
		t.Fatal(spec)
	}
	p3["includes"] = []any{app.Key() + "#S3"}
	p3["implementations"] = []any{ledger}
	if err := c.resolveComposition(platform); err == nil {
		t.Fatal("accepted silent included override")
	}
	delete(p3, "implementations")
	p3["remove"] = doc{"implementations": []any{"ledger"}}
	if err := c.resolveComposition(platform); err == nil {
		t.Fatal("accepted removal of protected implementation")
	}
	delete(p3, "remove")
	p3["bindings"] = []any{doc{"from": "api", "input": "database", "to": "wrong-contract/ledger"}}
	if err := c.resolveComposition(platform); err == nil {
		t.Fatal("accepted wrong owner")
	}
	delete(p3, "bindings")
	p3["id"] = "p2"
	if err := c.resolveComposition(platform); err == nil {
		t.Fatal("accepted duplicate state id")
	}
	p3["id"] = "p3"
	p3["basedOn"] = proposal.Key() + "#after"
	if err := c.resolveComposition(platform); err == nil || !strings.Contains(err.Error(), "cyclic") {
		t.Fatal(err)
	}
}

func TestIncludedContractAuthority(t *testing.T) {
	c := sample(t)
	plan := func(id, subject string, states ...any) *Entity {
		e := &Entity{Kind: "Contract", ID: id, Version: "1.0.0", Lifecycle: doc{"status": "Published"}, Specification: doc{"declarations": states}}
		if subject != "" {
			e.Specification["specifies"] = []any{subject}
		}
		c[e.Key()] = e
		return e
	}
	const app = "Application/transaction"
	db := func(subject string) doc {
		return doc{"id": "db", "blueprint": "Blueprint/on-premises-postgresql/1.0.0", "specifies": []any{doc{"target": subject}}}
	}
	host := doc{"id": "host", "blueprint": "Blueprint/public-api/1.0.0", "specifies": []any{doc{"target": app + "#api"}}}
	current := plan("old-plan", app, doc{"id": "s2", "implementations": []any{db(app + "#db"), host}})
	other := plan("another", "Application/orders", doc{"id": "s1", "implementations": []any{db("Application/orders#db")}})
	predecessor := current.Key() + "#s2"
	change := doc{"id": "db", "blueprint": "Blueprint/regional-ha/1.1.2", "configuration": doc{"readers": 1}}
	successor := plan("renamed", app, doc{"id": "s3", "basedOn": predecessor, "implementations": []any{change}})
	partial := plan("db-plan", app+"#db", doc{"id": "s3", "basedOn": predecessor, "implementations": []any{change}})
	baseline := doc{"id": "p2", "includes": []any{predecessor, other.Key() + "#s1"}, "bindings": []any{
		doc{"from": app + "#api", "input": "database", "to": "old-plan/db", "output": "writer"},
	}}
	target := doc{"id": "p3", "basedOn": "p2", "includes": []any{successor.Key() + "#s3"}}
	platform := plan("platform", "", baseline, target)
	check := func(expected int) {
		t.Helper()
		if err := c.resolveComposition(platform); err != nil {
			t.Fatal(err)
		}
		state := contractState(platform, "p3", "")
		if len(obj(obj(platform.Specification["selections"])["p3"])) != expected || len(list(state["implementations"])) != 3 || len(list(obj(platform.Specification["findings"])["p3"])) != 0 {
			t.Fatal(platform.Specification)
		}
		link := obj(list(state["bindings"])[0])
		if link["from"] != "host" {
			t.Fatal(link)
		}
		for _, r := range list(state["implementations"]) {
			if (obj(r)["id"] == link["to"]) != (obj(r)["blueprint"] == change["blueprint"]) {
				t.Fatal("binding was misdirected", state)
			}
		}
	}
	check(2)
	target["includes"] = []any{partial.Key() + "#s3"}
	check(3)
	if obj(obj(obj(platform.Specification["origins"])["p3"])["implementations"])["host"] != predecessor {
		t.Fatal("partial selection replaced host")
	}
	stale := plan("stale", app, doc{"id": "s3", "implementations": []any{db(app + "#db")}})
	target["includes"] = []any{stale.Key() + "#s3"}
	if err := c.resolveComposition(platform); err == nil || !strings.Contains(err.Error(), "predecessor") {
		t.Fatal(err)
	}
	target["includes"] = []any{successor.Key() + "#s3", partial.Key() + "#s3"}
	if err := c.resolveComposition(platform); err == nil || !strings.Contains(err.Error(), "conflicting") {
		t.Fatal(err)
	}
}
