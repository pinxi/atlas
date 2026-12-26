package main

import (
	"fmt"
	"math"
	"strings"
)

func (c Catalog) implementationConfig(s doc, id string) (doc, error) {
	for _, v := range list(s["implementations"]) {
		d := obj(v)
		if d["id"] != id {
			continue
		}
		key := str(d["blueprint"])
		pattern, err := c.resolvePattern(key, map[string]bool{})
		if err != nil {
			return nil, err
		}
		return configured(key, pattern.Specification, obj(d["configuration"]), nil, "", "")
	}
	return nil, fmt.Errorf("missing implementation %s", id)
}

func clusterBinding(s doc, id string) doc {
	for _, v := range list(s["bindings"]) {
		b := obj(v)
		if b["from"] == id && b["input"] == "cluster" {
			return b
		}
	}
	return nil
}

// The pool and the workload must select the same cluster implementation.
// Memory here is a declared upper bound, never a scheduling or isolation guarantee.
func (c Catalog) checkPlacement(s, b, pin doc) (doc, error) {
	key, state, _ := strings.Cut(str(pin["state"]), "#")
	if c[key] == nil {
		return nil, fmt.Errorf("unknown placement provider %s", key)
	}
	provider := contractState(c[key], state, "")
	pool, workload := str(pin["implementation"]), str(b["from"])
	host := clusterBinding(s, workload)
	if host == nil {
		return nil, fmt.Errorf("%s requires cluster and placement bindings", workload)
	}
	cluster, err := c.compareExport(s, host, str(pin["state"]))
	if err != nil {
		return nil, err
	}
	member := clusterBinding(provider, pool)
	if member == nil || member["to"] != cluster["implementation"] || member["output"] != cluster["output"] {
		return nil, fmt.Errorf("%s: pool %s does not belong to cluster %s", workload, pool, cluster["implementation"])
	}
	limits, err := c.implementationConfig(provider, pool)
	if err != nil {
		return nil, err
	}
	cfg, err := c.implementationConfig(s, workload)
	if err != nil {
		return nil, err
	}
	required := str(cfg["requiredPlacement"])
	if required != "" && required != limits["placementClass"] {
		return nil, fmt.Errorf("%s requires %s placement, got %v", workload, required, limits["placementClass"])
	}
	result := doc{"requiredPlacement": required}
	if cfg["memoryRequestGiB"] == nil {
		return result, nil
	}
	memory, overhead, nodes := number(limits["memoryGiB"]), number(limits["overheadGiB"]), number(limits["maximumNodes"])
	request, parallel := number(cfg["memoryRequestGiB"]), number(cfg["parallelism"])
	if overhead <= 0 || memory <= overhead || nodes < 1 || request <= 0 || parallel < 1 ||
		math.Trunc(nodes) != nodes || math.Trunc(parallel) != parallel {
		return nil, fmt.Errorf("invalid memory or capacity limits for %s", workload)
	}
	available := memory - overhead
	if request > available {
		return nil, fmt.Errorf("%s requires %.0f GiB per worker, pool %s has only %.0f GiB allocatable per node", workload, request, pool, available)
	}
	// Whole workers must fit a node. Total pool memory alone is insufficient.
	maxWorkers := math.Floor(available/request) * nodes
	if parallel > maxWorkers {
		return nil, fmt.Errorf("%s requests %.0f workers of %.0f GiB each, pool %s fits at most %.0f", workload, parallel, request, pool, maxWorkers)
	}
	result["memoryRequestGiB"], result["parallelism"], result["totalRequestGiB"] = request, parallel, request*parallel
	result["allocatablePerNodeGiB"], result["maximumNodes"], result["maximumWorkers"] = available, nodes, maxWorkers
	return result, nil
}
