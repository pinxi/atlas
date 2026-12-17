package main

import (
	_ "embed"
	"encoding/json"
	"net/http"
	"os"
	"slices"
	"testing"
)

//go:embed seed.json
var seed []byte

func TestMergeEvidence(t *testing.T) {
	a := activity{}
	d := declaration{"api", "PRODUCES", "record"}
	a.add(d, evidence{})
	a.add(d, evidence{"place-order", "persist"})
	a.add(d, evidence{"place-order", "persist"})
	a.add(d, evidence{"amend-order", "persist"})
	a.add(declaration{"api", "CONSUMES", "record"}, evidence{"export", "retrieve"})
	if len(a.Exchanges) != 2 || !a.Exchanges[0].Direct || len(a.Exchanges[0].Evidence) != 2 || a.Exchanges[1].Direct {
		t.Fatalf("%+v", a.Exchanges)
	}
}

func fixture(t *testing.T) *workspace {
	t.Helper()
	var d struct {
		Activities, Workflows, Information records
		Snapshots                          map[string]app
		Scopes                             []scope
	}
	if err := json.Unmarshal(seed, &d); err != nil {
		t.Fatal(err)
	}
	return &workspace{Data: doc{"activities": d.Activities, "workflows": d.Workflows, "information": d.Information}, Apps: d.Snapshots, Scopes: d.Scopes}
}

func TestWorkflowScopes(t *testing.T) {
	w := fixture(t)
	if err := w.resolveActivities(); err != nil {
		t.Fatal(err)
	}
	for ref, count := range map[string]int{"orders/S1": 1, "orders/S2": 2, "orders/S3": 3, "orders/S4": 3, "orders/S5": 3, "billing/S1": 0} {
		a := w.Activities[ref]
		if len(a.Workflows) != count {
			t.Fatalf("%s workflow count", ref)
		}
	}
	validate := w.Activities["orders/S3"].Workflows[0].Steps[1]
	if !slices.Equal(validate.Consumes, []string{"request"}) || len(validate.Produces) != 0 || !slices.Equal(validate.Transitions, []transition{{"persist", "valid"}, {"reject", "invalid"}}) {
		t.Fatalf("%+v", validate)
	}
	for _, test := range []string{"unknown performer", "nonlocal transition", "duplicate step"} {
		t.Run(test, func(t *testing.T) {
			x := fixture(t)
			f := w.Activities["orders/S3"].Workflows[0]
			f.Steps = slices.Clone(f.Steps)
			switch test {
			case "unknown performer":
				f.Steps[0].Performer = "missing"
			case "nonlocal transition":
				f.Steps[0].Transitions = []transition{{To: "retrieve"}}
			case "duplicate step":
				f.Steps[0].ID = f.Steps[1].ID
			}
			raw, err := json.Marshal(f)
			if err != nil {
				t.Fatal(err)
			}
			x.Data["workflows"].(records)[f.ID] = raw
			if x.resolveActivities() == nil {
				t.Fatal("accepted invalid workflow")
			}
		})
	}
}

func TestGraphEvidence(t *testing.T) {
	base := os.Getenv("EXPLORER_API")
	if base == "" {
		t.Skip("set EXPLORER_API to the running API URL")
	}
	response, err := http.Get(base + "/api/explorer")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	var data struct {
		Activities      map[string]activity
		ExchangeRollups map[string][]rollup
	}
	if err = json.NewDecoder(response.Body).Decode(&data); err != nil {
		t.Fatal(err)
	}
	target := data.Activities["orders/S3"]
	if !slices.ContainsFunc(target.Exchanges, func(x exchange) bool {
		return x.declaration == (declaration{"api", "PRODUCES", "record"}) && !x.Direct && slices.Equal(x.Evidence, []evidence{{"place-order", "persist"}})
	}) {
		t.Fatal("missing step provenance")
	}
	for scope, n := range map[string]int{"ecommerce/p1": 1, "ecommerce/p2": 2, "ecommerce/p3/orders": 2, "ecommerce/p3/orders/Batch": 1} {
		rows := data.ExchangeRollups[scope]
		i := slices.IndexFunc(rows, func(r rollup) bool { return r.Relationship == "CONSUMES" && r.Object == "record" })
		if i < 0 || len(rows[i].Origins) != n {
			t.Fatalf("wrong record consumers for %s", scope)
		}
	}
}
