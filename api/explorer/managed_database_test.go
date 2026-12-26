package main

import (
	"strings"
	"testing"
)

func TestManagedDatabaseRequests(t *testing.T) {
	c := sample(t)
	const base = "Blueprint/managed-relational-database/1.0.0"
	family, err := c.resolve(base)
	if err != nil || family.Specification["abstract"] != true || len(list(family.Specification["includes"])) != 0 {
		t.Fatal("base should defer Product selection", err)
	}
	for kind, other := range map[string]string{"aurora": "mysql", "rds": "oracle"} {
		key := "Blueprint/managed-" + kind + "/1.0.0"
		r, err := c.resolvePattern(key, map[string]bool{})
		if err != nil {
			t.Fatal(err)
		}
		if r.Origins["configuration.engine"] != base || r.Origins["includes.database"] != key || len(list(r.Specification["implements"])) != 1 {
			t.Fatal("missing family or product evidence", r.Origins)
		}
		product := "Product/amazon-" + kind + "/1.0.0"
		for _, reader := range []bool{true, false} {
			cfg, err := configured(key, r.Specification, doc{"engine": other, "dedicatedReader": reader}, nil, "", "")
			if err != nil {
				t.Fatal(err)
			}
			ports, err := c.resolveInterfaces(r.Specification, cfg)
			if err != nil {
				t.Fatal(err)
			}
			outputs := obj(ports["outputs"])
			writer := obj(outputs["writer"])
			if (outputs["reader"] != nil) != reader || writer["product"] != product || obj(writer["connectivity"])["protocol"] != other {
				t.Fatal(outputs)
			}
		}
		if _, err := c.resolveInterfaces(r.Specification, doc{"engine": "unavailable", "dedicatedReader": true, "encryptionInTransit": "TLS"}); err == nil {
			t.Fatal("unsupported engine")
		}
		if _, err := configured(key, r.Specification, doc{"encryptionAtRest": false}, nil, "", ""); err == nil {
			t.Fatal("unencrypted storage allowed")
		}
	}
}
func TestManagedReaderAccess(t *testing.T) {
	c := sample(t)
	k := "Blueprint/managed-rds/1.0.0"
	reader := obj(obj(obj(c[k].Specification["interfaces"])["outputs"])["reader"])
	reader["source"] = "database.writer"
	if _, err := c.resolve(k); err == nil || !strings.Contains(err.Error(), "read-only") {
		t.Fatal("writer presented as a dedicated reader", err)
	}
}

func TestMissingRequestedReader(t *testing.T) {
	c := sample(t)
	e := c["Contract/orders-database/0.1.0"]
	if e == nil {
		t.Fatal("missing comparison fixture")
	}
	obj(obj(obj(obj(e.Specification["target"])["implementations"])["orders-db"])["configuration"])["dedicatedReader"] = false
	err := c.resolveComposition(e)
	if err == nil {
		err = c.projectContract(e, &projection{nodes: map[string]doc{}})
	}
	if err == nil || !strings.Contains(strings.ToLower(err.Error()), "reader") {
		t.Fatal("expected unresolved reader binding", err)
	}
}
