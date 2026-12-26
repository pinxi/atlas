package main

import (
	"bytes"
	"encoding/json"
	"os"
	"slices"
	"testing"
)

func sample(t *testing.T) Catalog {
	t.Helper()
	data, err := os.ReadFile("atlas.json")
	if err != nil {
		t.Fatal(err)
	}
	var rows []*Entity
	if err = json.Unmarshal(data, &rows); err != nil {
		t.Fatal(err)
	}
	additions, err := agreementSeed()
	if err != nil {
		t.Fatal(err)
	}
	rows = append(rows, additions...)
	c := Catalog{}
	for _, r := range rows {
		if c[r.Key()] != nil {
			t.Fatal("duplicate", r.Key())
		}
		c[r.Key()] = r
	}
	for _, e := range c {
		if err := c.resolveComposition(e); err != nil {
			t.Fatalf("%s: %v", e.Key(), err)
		}
		seedGovernance(e)
	}
	return c
}
func TestPrivateAPI(t *testing.T) {
	c := sample(t)
	for _, k := range []string{"Blueprint/private-api/1.0.0", "Blueprint/private-api/1.1.0"} {
		e := c[k]
		r, err := c.resolve(k)
		if err != nil {
			t.Fatal(err)
		}
		if r.Origins["configuration.encrypted"] != "Blueprint/compute/1.0.0" || len(list(r.Specification["includes"])) != len(list(c["Blueprint/compute/1.0.0"].Specification["includes"]))+1 {
			t.Fatal(r)
		}
		if (number(obj(r.Specification["configuration"])["max"]) == 10) != (e.Version == "1.1.0") {
			t.Fatal(r)
		}
		d, err := parseDefinition(render(e))
		if err != nil || !bytes.Equal(raw(d), raw(objFrom(t, e))) {
			t.Fatal(err, d)
		}
		if !slices.ContainsFunc(list(r.Specification["includes"]), func(sel any) bool { return obj(sel)["product"] == "Product/amazon-ec2-auto-scaling/1.0.0" }) {
			t.Fatal("missing inherited Product")
		}
		obj(c["Blueprint/private-api/1.1.0"].Specification["configuration"])["encrypted"] = false
		if _, err = c.resolve("Blueprint/private-api/1.1.0"); err == nil {
			t.Fatal("fixed value overridden")
		}
		delete(obj(c["Blueprint/private-api/1.1.0"].Specification["configuration"]), "encrypted")
	}
}
func objFrom(t *testing.T, e *Entity) doc {
	var d doc
	if err := json.Unmarshal(raw(e), &d); err != nil {
		t.Fatal(err)
	}
	return d
}

func TestAllRecords(t *testing.T) {
	c := sample(t)
	for k, e := range c {
		seedGovernance(e)
		d, err := parseDefinition(render(e))
		if err != nil || !bytes.Equal(raw(d), raw(objFrom(t, e))) {
			t.Fatalf("%s round-trip %v", k, err)
		}
	}
	if _, err := c.projection(); err != nil {
		t.Fatal(err)
	}
}

func TestGraphIntegrity(t *testing.T) {
	c := sample(t)
	for _, e := range c {
		seedGovernance(e)
	}
	p, err := c.projection()
	if err != nil {
		t.Fatal(err)
	}
	again, err := c.projection()
	if err != nil || !bytes.Equal(raw(p.edges), raw(again.edges)) || !bytes.Equal(raw(p.nodes), raw(again.nodes)) {
		t.Fatal("projection drift", err)
	}
	for key, n := range p.nodes {
		for field := range n {
			switch field {
			case "key", "id", "kind", "name", "version", "abstract":
			default:
				t.Fatal("nonidentity property", key, field)
			}
		}
	}
	for key := range c {
		if len(c.relationships(key, p.edges, "")) == 0 {
			t.Fatal("missing revision", key)
		}
	}
	kinds := map[string]bool{}
	for _, e := range c {
		kinds[e.Kind] = true
	}
	if len(kinds) != 8 {
		t.Fatal(kinds)
	}
	for _, k := range []string{"Application", "Platform", "Product", "Blueprint", "Workflow", "Contract", "InformationObject", "Capability"} {
		if !kinds[k] {
			t.Fatal("missing managed kind", k)
		}
	}
	verbs := map[string]bool{}
	for _, rule := range relationshipRules {
		verbs[rule.verb] = true
	}
	if len(verbs) != 15 || verbs["OWNS"] {
		t.Fatal(verbs)
	}
}

func TestTechnicalCapabilities(t *testing.T) {
	c := sample(t)
	has := func(key, ref string) bool {
		return slices.ContainsFunc(c.classifications(key), func(row doc) bool { return row["ref"] == ref })
	}
	private := "Blueprint/private-api/1.0.0"
	product := "Product/amazon-ec2-auto-scaling/1.0.0"
	predictive := "Capability/predictive-scaling/1.0.0"
	if !has(product, predictive) || has(private, predictive) || !has(private, "Capability/auto-scaling/1.0.0") {
		t.Fatal("vendor and architectural outcomes conflated")
	}
}

func TestRejectMalformedRecords(t *testing.T) {
	for name, modify := range map[string]func(Catalog){
		"duplicate local component": func(c Catalog) {
			a := list(c["Application/orders/1.1.0"].Specification["components"])
			obj(a[1])["id"] = obj(a[0])["id"]
		},
		"missing performer": func(c Catalog) {
			obj(list(c["Workflow/place-order/1.0.0"].Specification["steps"])[0])["performer"] = "Application/orders#absent"
		},
		"foreign transition": func(c Catalog) {
			obj(list(c["Workflow/place-order/1.0.0"].Specification["steps"])[0])["transitions"] = []any{doc{"to": "absent"}}
		},
		"duplicate subsystem member": func(c Catalog) {
			obj(list(c["Application/orders/1.1.0"].Specification["subsystems"])[0])["components"] = []any{"api", "api"}
		},
		"fixed override": func(c Catalog) {
			obj(c["Blueprint/private-api/1.1.0"].Specification["configuration"])["encrypted"] = false
		},
		"mixed composition cycle": func(c Catalog) {
			s := c["Blueprint/compute/1.0.0"].Specification
			s["includes"] = append(list(s["includes"]), doc{"id": "recursive", "blueprint": "Blueprint/private-api/1.0.0"})
		},
		"bad contribution": func(c Catalog) {
			obj(list(c["Blueprint/private-api/1.0.0"].Specification["implements"])[0])["through"] = []any{"absent"}
		},
		"missing Product": func(c Catalog) { delete(c, "Product/amazon-ec2-auto-scaling/1.0.0") },
		"wrong classification": func(c Catalog) {
			c["Product/amazon-ec2-auto-scaling/1.0.0"].Specification["provides"] = []any{"Capability/order-processing/1.0.0"}
		},
		"capability hierarchy cycle": func(c Catalog) { k := "Capability/order-processing/1.0.0"; c[k].Specification["includes"] = []any{k} },
		"duplicate current":          func(c Catalog) { c["Application/orders/1.0.0"].Lifecycle["current"] = true },
		"unknown kind":               func(c Catalog) { c["Application/orders/1.1.0"].Kind = "Subsystem" },
	} {
		t.Run(name, func(t *testing.T) {
			c := sample(t)
			modify(c)
			if _, err := c.projection(); err == nil {
				t.Fatal("accepted invalid record")
			}
		})
	}
}

func TestNestedComposition(t *testing.T) {
	c := sample(t)
	const parent = "Blueprint/private-api/1.0.0"
	const child = "Blueprint/regional-ha/1.0.0"
	s := c[parent].Specification
	s["includes"] = append(list(s["includes"]), doc{"id": "db", "blueprint": child})
	original := raw(s)
	r, err := c.resolve(parent)
	if err != nil {
		t.Fatal(err)
	}
	if slices.Contains(refs(obj(r.Specification["interfaces"])["outputs"]), "reader") {
		t.Fatal("child output leaked")
	}
	if r.Origins["configuration.db.readers"] != child {
		t.Fatal("child origin missing")
	}
	cfg, err := configured(parent, r.Specification, doc{"db": doc{"readers": float64(2)}}, r.Origins, "configuration.", "test")
	if err != nil {
		t.Fatal(err)
	}
	if obj(cfg["db"])["instanceClass"] != "db.r7g.large" || number(obj(cfg["db"])["readers"]) != 2 || r.Origins["configuration.db.readers"] != "test" || r.Origins["configuration.db.instanceClass"] != child {
		t.Fatal("nested defaults or origins lost")
	}
	if err := validateResolvedConfig(parent, r, doc{"db": doc{"bad": true}}); err == nil {
		t.Fatal("invalid nested override accepted")
	}
	if !bytes.Equal(original, raw(s)) {
		t.Fatal("authored definition mutated")
	}
	c[child].Specification["includes"] = []any{doc{"id": "cycle", "blueprint": parent}}
	if _, err := c.resolve(parent); err == nil {
		t.Fatal("composition cycle accepted")
	}
}
func TestInheritedPortConstraints(t *testing.T) {
	c := sample(t)
	const k = "Blueprint/private-api/1.1.0"
	s := c[k].Specification
	s["specializes"] = "Blueprint/private-api/1.0.0"
	delete(s, "includes")
	obj(obj(s["interfaces"])["inputs"])["database"] = "endpoint"
	if _, err := c.resolve(k); err == nil {
		t.Fatal("inherited input constraint lost")
	}
}

func TestContradictoryConstraint(t *testing.T) {
	c := sample(t)
	constraints := obj(c["Blueprint/compute/1.0.0"].Specification["constraints"])
	constraints["overrides"] = append(list(constraints["overrides"]), "encrypted")
	if _, err := c.projection(); err == nil {
		t.Fatal("fixed and overridable constraint accepted")
	}
}
