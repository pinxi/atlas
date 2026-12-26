package main

import (
	"bytes"
	"slices"
	"testing"
)

// Round-trip the original comparison through the concise authoring surface.
func TestConciseBanking(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	want := c.scenario(e, "p2", "p3")
	spec := authored(copyState(e.Specification))
	spec["specifies"] = []any{"Platform/banking", "Application/transaction#api", "Application/transaction#db"}
	for i, field := range []string{"baseline", "target"} {
		d := obj(list(spec["states"])[i])
		delete(d, "role")
		delete(d, "basedOn")
		impl, bindings := doc{}, doc{}
		for _, v := range list(d["implementations"]) {
			r := obj(v)
			impl[str(r["id"])] = r
			delete(r, "id")
			if r["specifies"] == nil {
				r["specifies"] = []any{}
			}
		}
		for _, v := range list(d["bindings"]) {
			b := obj(v)
			bindings[compositionKey("bindings", v)] = b
			delete(b, "from")
			delete(b, "input")
		}
		d["implementations"], d["bindings"] = impl, bindings
		spec[field] = d
	}
	delete(spec, "states")
	y := render(spec)
	parsed, err := parseDefinition(y)
	if err != nil {
		t.Fatal(err)
	}
	e.Specification = parsed
	for range 2 {
		if err := c.resolveComposition(e); err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(raw(authored(e.Specification)), raw(spec)) {
			t.Fatal("authored fields changed")
		}
		got := c.scenario(e, "p2", "p3")
		for _, k := range []string{"changes", "differences"} {
			if !bytes.Equal(raw(got[k]), raw(want[k])) {
				t.Errorf("different %s: %s", k, raw(got[k]))
			}
		}
		if err := c.projectRecord(e, &projection{nodes: map[string]doc{}}); err != nil {
			t.Fatal(err)
		}
	}
}

func TestIndependentSettlement(t *testing.T) {
	c := sample(t)
	e := c["Contract/settlement-subscription/0.1.0"]
	old := c.scenario(c["Contract/banking/2.0.0"], "p3", "p4")
	got := c.scenario(e, "p3", "cutover")
	if !bytes.Equal(raw(old["differences"]), raw(got["differences"])) {
		t.Fatal("unexpected cutover changes")
	}
	for _, edit := range []func(doc){
		func(s doc) { s["options"] = doc{"a": doc{}, "b": doc{}} },
		func(s doc) { obj(s["baseline"])["basedOn"] = "Contract/banking/2.0.0" },
		func(s doc) { obj(s["target"])["basedOn"] = "p4" },
		func(s doc) { obj(s["target"])["bindings"] = doc{"bad": doc{}} },
	} {
		s := copyState(authored(e.Specification))
		edit(s)
		d := *e
		d.Specification = s
		if err := c.resolveComposition(&d); err == nil {
			t.Fatal(s)
		}
	}
}

func TestConciseEmptyBaseline(t *testing.T) {
	c := sample(t)
	e := c["Contract/settlement-subscription/0.1.0"]
	e.Specification = doc{
		"specifies": []any{"Application/transaction"},
		"scope":     doc{"objective": "Greenfield hosting"},
		"baseline":  doc{"id": "empty", "empty": true},
		"target": doc{"id": "start", "applications": []any{"Application/transaction/1.1.0"},
			"implementations": doc{
				"api":       doc{"specifies": "Application/transaction#api", "blueprint": "Blueprint/public-api/1.0.0"},
				"publisher": doc{"specifies": "Application/transaction#publisher", "blueprint": "Blueprint/private-worker/2.1.0"},
				"db":        doc{"specifies": "Application/transaction#db", "blueprint": "Blueprint/on-premises-postgresql/1.0.0"}},
			"bindings": doc{"api.database": "db", "publisher.database": doc{"to": "db", "output": "reader"}}}}
	if err := c.resolveComposition(e); err != nil {
		t.Fatal(err)
	}
	if _, err := c.projection(); err != nil {
		t.Fatal(err)
	}
}

func TestRecoveryEvidenceGate(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	const subject = "Application/transaction#db"
	e.Specification["specifies"] = []any{subject}
	e.Specification["requirements"] = append(list(e.Specification["requirements"]), doc{"id": "dr", "recoveryFor": subject})
	for _, id := range []string{"p2", "p3"} {
		issues := stateAcceptanceIssues(e, id)
		if slices.Contains(issues, "unresolved recovery for "+subject) != (id == "p2") {
			t.Fatal(issues)
		}
	}
	v, err := c.effective(e.Key())
	if err != nil {
		t.Fatal(err)
	}
	incorporated := obj(obj(obj(v.Specification["obligations"])["p3"])["included"])
	if len(list(incorporated["Contract/transaction/2.0.0#S3"])) == 0 {
		t.Fatal(incorporated)
	}
}
