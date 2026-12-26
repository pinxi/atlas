package main

import (
	"encoding/json"
	"testing"
)

func TestPatternDirectory(t *testing.T) {
	c := sample(t)
	w, err := c.workspace()
	if err != nil {
		t.Fatal(err)
	}
	var catalog map[string]doc
	if err = json.Unmarshal(raw(w.Data["catalog"]), &catalog); err != nil {
		t.Fatal(err)
	}
	for pin, e := range c {
		if e.Kind != "Blueprint" {
			continue
		}
		row := catalog[e.alias()]
		if row["record"] != pin {
			t.Errorf("missing or shadowed revision %s", pin)
		}
		meta := obj(row["metadata"])
		for _, field := range []string{"bucket", "capability", "provider", "hosting"} {
			if str(meta[field]) == "" {
				t.Errorf("%s missing %s", pin, field)
			}
		}
		if parent := c[str(e.Specification["specializes"])]; parent != nil {
			base := obj(catalog[parent.alias()]["metadata"])
			if meta["capability"] != base["capability"] || meta["bucket"] != base["bucket"] {
				t.Errorf("%s separated from %s", pin, parent.Key())
			}
		}
	}
	c["Blueprint/compute/1.0.0"].Metadata["primaryCapability"] = "Capability/relational-database/1.0.0"
	if _, err = c.projection(); err == nil {
		t.Error("accepted an unrelated primary capability")
	}
}

func TestOrdersReaderCapacity(t *testing.T) {
	c := sample(t)
	const parent = "Blueprint/aurora-postgresql/1.0.0"
	const pattern = "Blueprint/regional-ha/1.0.0"
	if c[parent].Specification["abstract"] != true || c[pattern].Specification["specializes"] != parent {
		t.Fatal("missing Aurora parent")
	}
	r, err := c.resolve(pattern)
	if err != nil || r.Origins["includes.cluster"] != parent {
		t.Fatal("missing inherited Aurora product", err)
	}
	for _, version := range []string{"1.0.0", "1.1.0"} {
		contract := c["Contract/orders/"+version]
		for stage, want := range map[string]float64{"S3": 1, "S4": 2} {
			s := contractState(contract, stage, "")
			var ledger doc
			for _, v := range list(s["implementations"]) {
				if obj(v)["id"] == "orders-db" {
					ledger = obj(v)
				}
			}
			if ledger["blueprint"] != pattern || obj(ledger["configuration"])["readers"] != want {
				t.Errorf("%s %s expected Regional HA and %v readers, got %v", version, stage, want, ledger)
			}
		}
	}
}
