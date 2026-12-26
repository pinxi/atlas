package main

import (
	"reflect"
	"slices"
	"strconv"
	"testing"
)

func TestBankingLocationsAndPaths(t *testing.T) {
	c := sample(t)
	const key = "Contract/banking/2.0.0"
	e := c[key]
	before := copyState(e.Specification)
	eff, err := c.effective(key)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"p2", "p3"} {
		state := contractState(&Entity{Specification: eff.Specification}, id, "")
		found := map[string]string{}
		for _, v := range list(state["representations"]) {
			r := obj(v)
			found[str(r["implementation"])] = str(r["role"])
		}
		if found["transaction-db"] != "authoritative" || found["transaction-topic"] != "transport" || found["settlement-db"] != "authoritative" || (found["transaction-db-recovery"] == "recovery") != (id == "p3") {
			t.Fatal(found)
		}
		for _, client := range []string{"transaction-publisher", "settlement-worker"} {
			if !slices.ContainsFunc(list(state["connectivity"]), func(v any) bool {
				l := obj(v)
				return l["from"] == client && l["to"] == "Platform/enterprise-messaging#streaming" && obj(l["evidence"])["via"] == "transaction-topic" && number(l["port"]) == 9098
			}) {
				t.Error(client, "did not resolve broker")
			}
		}
	}
	if !reflect.DeepEqual(before, e.Specification) {
		t.Fatal("derived locations mutated declarations")
	}
}
func TestInformationBindingExceptions(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/2.0.0"]
	s := contractState(e, "p3", "")
	ref := "InformationObject/transaction-record/1.0.0"
	edge := doc{"from": ref, "to": "transaction-db-recovery", "properties": doc{"role": "recovery"}}
	s["bindings"] = append(list(s["bindings"]), edge)
	var replication doc
	for _, v := range list(s["bindings"]) {
		if obj(v)["input"] == "replicationSource" {
			replication = obj(obj(v)["properties"])
		}
	}
	replication["includes"] = []any{ref}
	if _, err := c.projection(); err != nil {
		t.Fatal(err)
	}
	replication["includes"] = []any{"InformationObject/transaction-completed/2.0.0"}
	if _, err := c.projection(); err == nil {
		t.Fatal("invalid replication subset accepted")
	}
	delete(replication, "includes")
	obj(edge["properties"])["role"] = "authoritative"
	if _, err := c.projection(); err == nil {
		t.Fatal("conflicting authority accepted")
	}
}
func TestHistoricalRead(t *testing.T) {
	e := &Entity{Kind: "Contract", Specification: doc{"states": []any{doc{"realizations": []any{doc{"id": "api"}}}}}}
	digest := specDigest(e)
	body := string(raw(e))
	if err := e.readHistorical(); err != nil {
		t.Fatal(err)
	}
	if len(list(obj(list(e.Specification["states"])[0])["implementations"])) != 1 || digest != specDigest(e) || body != string(storedBody(e)) {
		t.Fatal("lost historical body or evidence")
	}
	patch := &Entity{Kind: "Contract", Specification: doc{"declarations": []any{doc{"remove": doc{"realizations": []any{"old-server"}}}}}}
	before := specDigest(patch)
	if err := patch.readHistorical(); err != nil {
		t.Fatal(err)
	}
	remove := obj(obj(list(patch.Specification["declarations"])[0])["remove"])
	if !slices.Equal(refs(remove["implementations"]), []string{"old-server"}) || specDigest(patch) != before {
		t.Fatal("lost remove-only declaration")
	}
	if normalizeState(doc{"implementations": []any{}, "realizations": []any{}}) == nil {
		t.Fatal("accepted conflicting vocabularies")
	}
}

func TestEffectiveBindingOrigins(t *testing.T) {
	c := sample(t)
	e := c["Contract/ecommerce/1.0.0"]
	source := copyState(e.Specification)
	r, err := c.effective(e.Key())
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(source, e.Specification) {
		t.Fatal("effective origins rewrote authored state")
	}
	s := contractState(&Entity{Specification: r.Specification}, "p3", "")
	effective := obj(obj(r.Specification["origins"])["p3"])
	authored := obj(obj(source["origins"])["p3"])
	j := 0
	for i, row := range list(contractState(e, "p3", "")["bindings"]) {
		b := obj(row)
		if informationBinding(b) {
			continue
		}
		want := obj(authored["bindings"])[strconv.Itoa(i)]
		got := obj(effective["bindings"])[strconv.Itoa(j)]
		if want == nil || want != got || obj(list(s["bindings"])[j])["from"] != b["from"] {
			t.Fatal(b, want, got)
		}
		j++
	}
	if obj(effective["representations"])["order-created"] != e.Key()+"#p3" {
		t.Fatal("wrong transport origin", effective)
	}
}
