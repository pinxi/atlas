package main

import (
	"context"
	"os"
	"testing"
)

// A session-local copy keeps the active draft fixture out of the shared graph.
func TestDraftGroup(t *testing.T) {
	for _, input := range []string{"broker", "subscribeEvents"} {
		t.Run(input, func(t *testing.T) { testDraftGroup(t, input) })
	}
}
func testDraftGroup(t *testing.T, input string) {
	if os.Getenv("ISOLATED_RECORD_TEST") != "1" {
		t.Skip("requires isolated catalog")
	}
	historicalFixture(t)
	ctx := context.Background()
	_, err := db.Exec(ctx, `
 INSERT INTO atlas_records(body) SELECT jsonb_set(jsonb_set(jsonb_set(body #- '{lifecycle,supersededBy}', '{lifecycle,current}', 'false'),'{lifecycle,status}','"Draft"'), '{version}', '"1.2.0"') FROM atlas_records WHERE kind='Contract' AND id='banking' AND version=$1`, map[string]string{"broker": "1.1.0", "subscribeEvents": "2.0.0"}[input])
	if err != nil {
		t.Fatal(err)
	}
	read := func() Catalog {
		t.Helper()
		c, err := loadCatalog(ctx)
		if err != nil {
			t.Fatal(err)
		}
		return c
	}
	const key = "Contract/banking/1.2.0"
	before := read()
	seq := int64(number(before[key].Audit["sequence"]))
	edit := groupEdit{Version: "1.2.0", Sequence: &seq, From: "settlement/settlement-worker", Input: input, Group: "test-saved", ExpectedGroup: "settlement-v2"}
	if err := updateGroup(ctx, "p3", edit); err == nil {
		t.Fatal("unexpected state edited")
	}
	if err := updateGroup(ctx, "p4", edit); err != nil {
		t.Fatal(err)
	}
	if err := updateGroup(ctx, "p4", edit); err != stale {
		t.Fatal("accepted stale sequence", err)
	}
	seq++
	if err := updateGroup(ctx, "p4", edit); err != stale {
		t.Fatal("accepted stale group", err)
	}
	after := read()
	for k, row := range before {
		if k != key && string(raw(row)) != string(raw(after[k])) {
			t.Fatal("changed other record", k)
		}
	}
	state := contractState(after[key], "p4", "")
	for _, b := range list(state["bindings"]) {
		if obj(b)["from"] == "settlement-worker" && obj(b)["input"] == edit.Input && obj(obj(b)["properties"])["consumerGroup"] == edit.Group {
			return
		}
	}
	t.Fatal("updated draft group missing after reload", state["bindings"])
}
