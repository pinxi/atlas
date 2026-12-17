package main

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

func isAgreement(e *Entity) bool {
	return e.Kind == "Contract" && e.Specification["scope"] != nil
}

var contractLedgers = []string{"approvals", "evidence", "certifications", "exceptions"}

// The external decision is evidence about this exact specification. It never
// adds a graph node, changes a pin or rewrites an earlier decision.
func validateExternal(e *Entity) error {
	digest := specDigest(e)
	for _, ledger := range contractLedgers {
		entries, ok := e.Governance[ledger].([]any)
		if !ok {
			return fmt.Errorf("%s must be a list", ledger)
		}
		for _, row := range entries {
			d := obj(row)
			if _, err := time.Parse(time.RFC3339, str(d["recordedAt"])); err != nil || strings.TrimSpace(str(d["reference"])) == "" || !strings.HasPrefix(str(d["specificationDigest"]), "sha256:") {
				return errors.New("external entry needs reference, digest and timestamp")
			}
			if d["specificationDigest"] != digest {
				continue
			} // Historical entry after a draft edit.
			switch ledger {
			case "evidence", "approvals":
				field, result := "approvalRequirements", "decision"
				if ledger == "evidence" {
					field, result = "evidenceRequirements", "result"
				}
				if !slices.ContainsFunc(list(e.Specification[field]), func(x any) bool { return obj(x)["id"] == d["requirement"] }) || strings.TrimSpace(str(d[result])) == "" {
					return fmt.Errorf("expected a valid %s reference and %s", field, result)
				}
				if ledger == "approvals" && !slices.Contains([]string{"Approved", "Rejected", "In review", "Withdrawn"}, str(d["decision"])) {
					return errors.New("invalid approval decision")
				}
			default:
				if strings.TrimSpace(str(d["status"])) == "" {
					return errors.New("external entry needs status")
				}
			}
		}
	}
	return nil
}

func appendExternal(e *Entity, body doc) error {
	ledger := str(body["collection"])
	entry := obj(body["entry"])
	if len(body) != 2 || !slices.Contains(contractLedgers, ledger) || entry == nil {
		return errors.New("expected collection and external entry")
	}
	entry["recordedAt"] = time.Now().UTC().Format(time.RFC3339Nano)
	entry["specificationDigest"] = specDigest(e)
	history := list(e.Governance[ledger])
	e.Governance[ledger] = append(history, entry)
	if err := validateExternal(e); err != nil {
		e.Governance[ledger] = history
		return err
	}
	return nil
}
