package main

import (
	"slices"
	"strings"
	"testing"
)

func TestComputeSelection(t *testing.T) {
	c := sample(t)
	provider := c["Contract/enterprise-compute/1.0.0"]
	if provider == nil {
		t.Fatal("missing compute platform")
	}
	baseline := contractState(provider, "p1", "")
	proposed := copyState(baseline)
	proposed["id"] = "upgrade"
	originalDigest := specDigest(c["Contract/risk-engine/1.0.0"])
	// Replace the hosting implementation while keeping its published interface.
	for _, r := range list(proposed["implementations"]) {
		if obj(r)["id"] == "primary-cluster" {
			obj(r)["id"] = "upgraded-cluster"
		}
	}
	for _, r := range list(proposed["bindings"]) {
		if obj(r)["to"] == "primary-cluster" {
			obj(r)["to"] = "upgraded-cluster"
		}
	}
	provider.Specification["states"] = append(list(provider.Specification["states"]), proposed)
	compare := func(app string) doc {
		t.Helper()
		s := contractState(c["Contract/"+app+"/1.0.0"], "S2", "")
		rows, err := c.providerComparisons(s, nil, provider.Key()+"#upgrade")
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range rows {
			if row["input"] == "cluster" {
				if obj(row["agreed"])["implementation"] != "primary-cluster" || obj(row["proposed"])["implementation"] != "upgraded-cluster" {
					t.Fatal(row)
				}
			}
			if row["input"] == "placement" {
				return row
			}
		}
		t.Fatal("missing placement binding")
		return nil
	}
	risk := compare("risk-engine")
	capacity := obj(risk["capacity"])
	if risk["proposedStatus"] != "Compatible" || number(capacity["totalRequestGiB"]) != 2048 || number(capacity["maximumWorkers"]) != 8 || number(capacity["allocatablePerNodeGiB"]) != 752 {
		t.Fatal(risk)
	}
	erp := compare("workforce")
	if erp["proposedStatus"] != "Compatible" || erp["requiredPlacement"] != "restricted" {
		t.Fatal(erp)
	}
	var batch, application doc
	for _, v := range list(proposed["implementations"]) {
		x := obj(v)
		switch x["id"] {
		case "memory-pool":
			batch = x
		case "application-pool":
			application = x
		}
	}
	if batch == nil || application == nil {
		t.Fatal("missing pools")
	}
	// A second cluster can only accept placements belonging to that cluster.
	member := clusterBinding(proposed, "application-pool")
	member["to"] = "unrelated-cluster"
	if row := compare("workforce"); row["proposedStatus"] != "Incompatible" || !strings.Contains(str(row["proposedIssue"]), "does not belong") {
		t.Fatal(row)
	}
	member["to"] = "upgraded-cluster"
	original := batch["configuration"]
	// Eight 512 GiB nodes have 3,968 GiB after overhead. No single
	// 496 GiB allocation can host a worker despite the aggregate capacity.
	for _, override := range []doc{{"maximumNodes": float64(3)}, {"memoryGiB": float64(512)}, {"maximumNodes": 4.5}} {
		cfg := doc{}
		for k, v := range obj(original) {
			cfg[k] = v
		}
		for k, v := range override {
			cfg[k] = v
		}
		batch["configuration"] = cfg
		if row := compare("risk-engine"); row["proposedStatus"] != "Incompatible" {
			t.Fatal(row)
		} else if override["memoryGiB"] != nil && !strings.Contains(str(row["proposedIssue"]), "496 GiB allocatable per node") {
			t.Fatal(row)
		}
	}
	batch["configuration"] = original
	bp := c[str(application["blueprint"])]
	general := *bp
	general.Version = "1.1.0"
	general.Specification = copyState(bp.Specification)
	obj(general.Specification["configuration"])["placementClass"] = "general"
	c[general.Key()] = &general
	application["blueprint"] = general.Key()
	if row := compare("workforce"); row["proposedStatus"] != "Incompatible" || !strings.Contains(str(row["proposedIssue"]), "restricted") {
		t.Fatal(row)
	}
	application["blueprint"] = bp.Key()
	old := application["subjects"]
	application["subjects"] = batch["subjects"]
	batch["subjects"] = old
	if row := compare("workforce"); row["proposedStatus"] != "Incompatible" {
		t.Fatal(row)
	}
	application["subjects"] = old
	batch["subjects"] = []any{}
	if row := compare("risk-engine"); row["proposedStatus"] != "Incompatible" {
		t.Fatal(row)
	}
	if row := compare("workforce"); row["proposedStatus"] != "Compatible" {
		t.Fatal(row)
	}
	if specDigest(c["Contract/risk-engine/1.0.0"]) != originalDigest {
		t.Fatal("provider upgrade rewrote agreed selection")
	}
}

func TestAlternativeHostingObligations(t *testing.T) {
	c := sample(t)
	for _, id := range []string{"risk-batch", "erp-fargate"} {
		t.Run(id, func(t *testing.T) {
			e := c["Contract/"+id+"/1.0.0"]
			before, after := contractState(e, "S2", ""), contractState(e, "target", "")
			if len(list(before["requires"])) != 1 || len(list(after["requires"])) != 0 || len(list(after["providerStates"])) != 0 {
				t.Fatal("incorrect Enterprise Compute selection", before["requires"], after["requires"])
			}
			for _, item := range list(after["bindings"]) {
				if b := obj(item); b["input"] == "cluster" || b["input"] == "placement" {
					t.Fatal("dangling Compute binding", b)
				}
			}
			if len(list(after["bindings"])) != len(list(before["bindings"]))-2 {
				t.Fatal("lost unrelated bindings")
			}
			check := func(host, key string, want float64) {
				t.Helper()
				for _, s := range []doc{before, after} {
					cfg, err := c.implementationConfig(s, host)
					if err != nil || number(cfg[key]) != want {
						t.Fatalf("%s %s=%v expected %v (%v)", host, key, cfg[key], want, err)
					}
				}
			}
			metrics := map[string]float64{}
			if id == "risk-batch" {
				check("engine", "memoryRequestGiB", 512)
				check("engine", "parallelism", 4)
				metrics = map[string]float64{"workerCapacityFailures": 0, "invalidInputEscapes": 0, "profileReplayMismatches": 0}
				profile := obj(c["InformationObject/risk-profile/1.0.0"].Specification["schema"])
				for _, key := range []string{"snapshotId", "positionsChecksum", "sourceChecksum", "modelVersion", "simulationSeed", "asOf"} {
					if !slices.Contains(refs(profile["fields"]), key) {
						t.Fatal("missing replay property", key)
					}
				}
				steps := list(c["Workflow/calculate-risk/1.0.0"].Specification["steps"])
				reject := false
				for _, item := range steps {
					step := obj(item)
					if step["id"] == "freeze" {
						for _, edge := range list(step["transitions"]) {
							if obj(edge)["to"] == "reject" && strings.Contains(str(obj(edge)["condition"]), "Incomplete") {
								reject = true
							}
						}
					}
					if step["id"] == "reject" && len(list(step["transitions"])) != 0 {
						t.Fatal("rejected inputs can reach simulation")
					}
				}
				if !reject {
					t.Fatal("incomplete feed has no rejection path")
				}
			} else {
				check("staging", "retentionDays", 1)
				check("identity", "sessionMinutes", 60)
				metrics = map[string]float64{"oldestRosterHours": 24, "loggedEmployeePayloads": 0, "maximumSessionMinutes": 60, "remainingGrants": 0, "unauthorizedReads": 0}
			}
			for _, v := range list(e.Specification["requirements"]) {
				for _, ac := range list(obj(v)["acceptanceCriteria"]) {
					m := obj(obj(ac)["measurement"])
					key := str(m["metric"])
					if want, ok := metrics[key]; ok && number(m["value"]) == want {
						delete(metrics, key)
					}
				}
			}
			if len(metrics) > 0 {
				t.Fatal("missing thresholds", metrics)
			}
			issues := stateAcceptanceIssues(e, "target")
			if !slices.Contains(issues, "missing Passed for ER-02") || !slices.Contains(issues, "missing Approved for AP-03") {
				t.Fatal("controls counted as demonstrated", issues)
			}
		})
	}
}
