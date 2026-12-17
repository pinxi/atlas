package main

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// The old fixture is a test oracle only. Compare the data consumed by existing
// deep links, including the order of interfaces, bindings and workflow steps.
func TestCompatibilityProjection(t *testing.T) {
	c := sample(t)
	w, err := c.workspace()
	if err != nil {
		t.Fatal(err)
	}
	var old, now doc
	if err = json.Unmarshal(seed, &old); err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw(w.Data), &now); err != nil {
		t.Fatal(err)
	}
	pins := obj(now["platformRecords"])
	if pins["ecommerce/p1"] != "Platform/ecommerce/1.0.0" || pins["ecommerce/p2"] != "Platform/ecommerce/1.1.0" {
		t.Fatalf("platform record links lost snapshot pins: %v", pins)
	}
	for k, v := range obj(old["catalog"]) {
		current := obj(obj(now["catalog"])[k])
		if len(obj(current["definition"])) == 0 || len(obj(current["effective"])) == 0 {
			t.Fatalf("definitions for %s missing", k)
		}
		delete(obj(current["metadata"]), "digest")
		if current["id"] == "" {
			t.Fatal("missing Blueprint id")
		}
		delete(current, "record")
		delete(current, "id")
		if strings.HasPrefix(str(current["name"]),"Private API"){delete(obj(current["inputs"]),"broker");delete(obj(current["inputs"]),"payment")}
 delete(current, "definition")
		delete(current, "display")
		delete(current, "origins")
		delete(current, "effective")
		for _, r := range list(obj(current["metadata"])["reviews"]) {
			delete(obj(r), "domain")
			delete(obj(r), "specificationDigest")
		}
		if !reflect.DeepEqual(v, current) {
			t.Fatalf("%s: expected %s, got %s", k, raw(v), raw(current))
		}
	}
	for _, group := range []string{"snapshots", "services", "platforms", "defaults"} {
		for k, v := range obj(old[group]) {
			current := obj(now[group])[k]
			delete(obj(current), "record")
			if !reflect.DeepEqual(v, current) {
				t.Fatalf("%s/%s: expected %s, got %s", group, k, raw(v), raw(current))
			}
		}
	}
	base := fixture(t)
	if err = base.resolveActivities(); err != nil {
		t.Fatal(err)
	}
	for k, want := range base.Activities {
		got := w.Activities[k]
		if !reflect.DeepEqual(want, got) {
			t.Fatalf("%s: expected %+v, got %+v", k, want, got)
		}
	}
	for _, s := range base.Scopes {
		if !slices.ContainsFunc(w.Scopes, func(x scope) bool { return reflect.DeepEqual(s, x) }) {
			t.Errorf("scope mismatch %+v", s)
		}
	}
	for key := range c {
		if strings.HasPrefix(key, "Product/amazon-ec2-auto-scaling/") {
			delete(c, key)
		}
	}
	if _, err = c.workspace(); err == nil {
		t.Fatal("accepted a missing Product")
	}
}

func TestWorkspaceInformationBindingScope(t *testing.T) {
	c := sample(t)
	for _, r := range list(obj(list(c["Contract/orders/1.0.0"].Specification["states"])[2])["representations"]) {
		b := obj(r)
		if str(b["object"]) == "InformationObject/record/3.1.0" {
			b["implementation"]="orders-api"
		}
	}
	w, err := c.workspace()
	if err != nil {
		t.Fatal(err)
	}
	for key, want := range map[string]string{"orders/S2": "db", "orders/S3": "api", "orders/S4": "db"} {
		if !slices.ContainsFunc(w.Activities[key].Information, func(item information) bool { return item.ID == "record" && item.Binding == want }) {
			t.Errorf("Order Record was not bound to %s in %s", want, key)
		}
	}
}

func TestSharedInformationBindingScope(t *testing.T) {
	c := sample(t)
	for _, r := range list(obj(list(c["Contract/banking/1.1.0"].Specification["states"])[2])["representations"]) {
		b := obj(r)
		if str(b["object"]) == "InformationObject/transaction-completed/2.0.0" {
			b["implementation"]="cache"
		}
	}
	w, err := c.workspace()
	if err != nil {
		t.Fatal(err)
	}
	bindings := w.Data["sharedInformationBindings"].(map[string]map[string]string)
	if bindings["banking/p3"]["transaction-completed"] != "Shared MSK" || bindings["banking/p4"]["transaction-completed"] != "Shared cache" {
		t.Fatal(bindings)
	}
	for _, item := range w.Activities["settlement/S1"].Information {
		if item.ID == "transaction-completed" && item.Binding != "" {
			t.Fatal("leaked shared binding", item)
		}
	}
}
