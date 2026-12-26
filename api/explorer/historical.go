package main

import (
	"encoding/json"
	"fmt"
	"reflect"
)

// Adapt historical snapshots in memory. A metadata edit must not change the
// specification covered by earlier approvals or production pins.
func (e *Entity) readHistorical() error {
	if e.Kind != "Contract" {
		return nil
	}
	for _, group := range []string{"states", "declarations"} {
		for _, v := range list(e.Specification[group]) {
			st := obj(v)
			_, old := st["realizations"]
			_, removed := obj(st["remove"])["realizations"]
			if !old && !removed {
				continue
			}
			if e.historical == nil {
				e.historical = copyState(e.Specification)
			}
			if err := normalizeState(st); err != nil {
				return err
			}
		}
	}
	for _, v := range obj(e.Specification["origins"]) {
		if err := normalizeState(obj(v)); err != nil {
			return err
		}
	}
	return nil
}

func normalizeState(st doc) error {
	if old, ok := st["realizations"]; ok {
		if _, both := st["implementations"]; both {
			return fmt.Errorf("conflicting implementation collections")
		}
		st["implementations"] = old
		delete(st, "realizations")
	}
	if remove := obj(st["remove"]); remove != nil {
		return normalizeState(remove)
	}
	return nil
}

func (e *Entity) signedSpecification() doc {
	if e.historical != nil {
		prior := &Entity{Kind: e.Kind, Specification: copyState(e.historical)}
		if prior.readHistorical() == nil && reflect.DeepEqual(e.Specification, prior.Specification) {
			return e.historical
		}
	}
	return e.Specification
}

func storedBody(e *Entity) json.RawMessage {
	original := *e
	original.Specification = e.signedSpecification()
	return raw(original)
}

func hasLegacyLocations(spec doc) bool {
	for _, v := range list(authored(spec)["states"]) {
		if obj(v)["representations"] != nil {
			return true
		}
	}
	return false
}

// Preserve an existing alignment field on the same historical implementation.
// New or changed alignments must use specifies.
func retainedField(states []any, state, item doc, field string, value any) bool {
	for _, v := range states {
		if obj(v)["id"] != state["id"] {
			continue
		}
		for _, old := range list(obj(v)["implementations"]) {
			if obj(old)["id"] == item["id"] {
				prior, ok := obj(old)[field]
				return ok && reflect.DeepEqual(value, prior)
			}
		}
	}
	return false
}
