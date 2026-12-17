package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func demoCatalog(t *testing.T) Catalog {
	t.Helper()
	buf, err := os.ReadFile("demo.json")
	if err != nil {
		t.Fatal(err)
	}
	var docs []Doc
	if err := json.Unmarshal(buf, &docs); err != nil {
		t.Fatal(err)
	}
	c := Catalog{}
	for _, r := range docs {
		c[str(r["id"])] = r
	}
	return c
}
func TestDemoExpansion(t *testing.T) {
	c := demoCatalog(t)
	for id := range c {
		if err := validate(c, id); err != nil {
			t.Fatal(err)
		}
	}
	for _, tc := range []struct {
		id, key, field, source string
		value                  any
	}{
		{"orders@hybrid", "app.api", "max", "variant", 6.0},
		{"orders@hybrid", "app.web", "internal", "fixed", false},
		{"orders@hybrid", "app.api", "database", "binding", "${data.oracle.writer}"},
		{"billing@hybrid", "app.api", "max", "instance", 8.0},
	} {
		d, err := expand(c, tc.id)
		if err != nil {
			t.Fatal(err)
		}
		entry := object(object(d["instances"])[tc.key])
		f := object(object(entry["inputs"])[tc.field])
		if f["source"] != tc.source || f["value"] != tc.value {
			t.Errorf("%+v: got %v", tc, f)
		}
	}
}
func TestBoundaries(t *testing.T) {
	c := demoCatalog(t)
	const v = "cloud/compute/variant/private-api@1.0.0"
	const sub = "orders/app@2"
	const snap = "orders@hybrid"
	inst := object(object(c[sub]["instances"])["api"])
	check := func(id, part string) {
		t.Helper()
		err := validate(c, id)
		if err == nil || !strings.Contains(err.Error(), part) {
			t.Fatalf("wanted %q, got %v", part, err)
		}
	}
	inst["inputs"] = Doc{"min": 0.0, "desired": 0.0, "max": 0.0}
	d, err := expand(c, sub)
	if err != nil {
		t.Fatal(err)
	}
	if object(object(object(object(d["instances"])["api"])["inputs"])["max"])["value"] != 0.0 {
		t.Fatal("lost zero")
	}
	inst["inputs"] = Doc{"max": 1.0}
	check(sub, "min <= desired")
	inst["inputs"] = Doc{"max": 101.0}
	check(sub, "maximum")
	inst["inputs"] = Doc{"max": "10"}
	check(sub, "number")
	inst["inputs"] = Doc{"encrypted": false}
	check(sub, "fixed")
	inst["inputs"] = Doc{}
	inst["parent"] = "another"
	check(sub, "mismatch")
	object(list(c[snap]["bindings"])[1])["input"] = "bucket"
	delete(inst, "parent")
	check(snap, "port type mismatch")
	c[v]["dependencies"] = []any{"missing-subnet"}
	check(v, "missing-subnet")
	delete(c[v], "dependencies")
	c[v]["parent"] = v
	check(v, "cycle")
}
func TestReciprocalPorts(t *testing.T) {
	c := demoCatalog(t)
	s := c["orders@current"]
	instances := object(c["orders/app@1"]["instances"])
	object(instances["web"])["outputs"] = Doc{"front": Doc{"type": "endpoint"}}
	object(object(instances["api"])["inputs"])["callback"] = Doc{"type": "endpoint", "required": true}
	if validate(c, "orders@current") == nil {
		t.Fatal("missing required callback accepted")
	}
	s["bindings"] = append(list(s["bindings"]), Doc{"source": "app.api", "input": "callback", "target": "app.web", "output": "front"})
	if err := validate(c, "orders@current"); err != nil {
		t.Fatal(err)
	}
}
