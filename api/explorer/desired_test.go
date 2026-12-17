package main

import (
	"encoding/json"
	"reflect"
	"testing"
	"time"
)

func TestDesiredState(t *testing.T) {
	c := sample(t)
	e := c["Contract/orders-data-modernization/1.0.0"]
	original := e.Specification
	selection := func() doc { return copyState(authored(original)) }
	t.Run("preserve frozen baseline with target edits", func(t *testing.T) {
		d := *e
		d.Specification = selection()
		config := obj(obj(obj(obj(d.Specification["target"])["implementations"])["db"])["configuration"])
		config["readers"] = float64(2)
		if err := c.materializeContract(&d, original, nil); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(contractState(e, "baseline", ""), contractState(&d, "baseline", "")) || specDigest(e) == specDigest(&d) {
			t.Fatal("incorrect freeze or digest")
		}
	})
	t.Run("production pin", func(t *testing.T) {
		source := c[productionOrders]
		pins, err := statePins(c, source, contractState(source, "S2", ""), time.Now())
		if err != nil {
			t.Fatal(err)
		}
		var stored productionPins
		if err = json.Unmarshal(raw(pins), &stored); err != nil {
			t.Fatal(err)
		}
		d := *e
		d.Specification = selection()
		base := obj(d.Specification["baseline"])
		delete(base, "contract")
		delete(base, "state")
		base["source"] = "production"
		base["sequence"] = float64(1)
		if err = c.materializeContract(&d, nil, stored); err != nil {
			t.Fatal(err)
		}
		c[d.Key()] = &d
		defer func() { c[e.Key()] = e }()
		if _, err = c.projection(); err != nil {
			t.Fatal(err)
		}
	})
	t.Run("inline", func(t *testing.T) {
		d := *e
		d.Specification = selection()
		base := obj(d.Specification["baseline"])
		delete(base, "contract")
		delete(base, "state")
		base["source"] = "inline"
		base["inline"] = contractState(c[productionOrders], "S2", "")
		if err := c.materializeContract(&d, nil, nil); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(original["states"], d.Specification["states"]) {
			t.Fatal("inline diverged")
		}
	})
	for _, edit := range []func(doc){
		func(s doc) { obj(s["baseline"])["state"] = "S4" },
		func(s doc) { obj(s["baseline"])["contract"] = "Contract/orders/1.1.0" },
		func(s doc) { s["states"] = []any{} },
		func(s doc) { obj(obj(s["target"])["implementations"])["api"] = doc{} },
		func(s doc) { obj(s["target"])["connectivity"] = []any{nil} },
	} {
		d := *e
		d.Specification = selection()
		edit(d.Specification)
		if c.materializeContract(&d, original, nil) == nil {
			t.Fatal("accepted invalid declaration")
		}
	}
}
