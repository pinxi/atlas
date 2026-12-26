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

func validateRequirementOptions(a agreementSpec) error {
	options := clauseIDs{}
	for _, s := range a.States {
		if s["role"] == "target" || s["role"] == "alternative" {
			options[str(s["id"])] = "option"
		}
	}
	for _, r := range a.Requirements {
		if r.RecoveryFor != "" && !slices.Contains(a.Specifies, r.RecoveryFor) {
			return fmt.Errorf("%s: recovery subject must be declared", r.ID)
		}
		if r.Options != nil && len(r.Options) == 0 {
			return fmt.Errorf("%s: omit options for a common requirement", r.ID)
		}
		if err := options.check(r.ID, "option", r.Options); err != nil {
			return err
		}
	}
	return nil
}

// Compute the closure from applicable requirements to criteria and tests.
// A shared test can carry distinct results for each candidate.
func acceptanceScope(e *Entity, state string) map[string]bool {
	applies := map[string]bool{}
	for _, v := range list(e.Specification["requirements"]) {
		r := obj(v)
		if r["options"] != nil && !slices.Contains(refs(r["options"]), state) {
			continue
		}
		applies[str(r["id"])] = true
		for _, criterion := range list(r["acceptanceCriteria"]) {
			applies[str(obj(criterion)["id"])] = true
		}
	}
	for _, field := range []string{"testing", "evidenceRequirements", "approvalRequirements"} {
		for _, v := range list(e.Specification[field]) {
			row := obj(v)
			active := row["scope"] == "EntireContract" || row["purpose"] == "Agreement"
			for _, f := range []string{"criteria", "requirements", "tests"} {
				for _, link := range refs(row[f]) {
					active = active || applies[link]
				}
			}
			if active {
				applies[str(row["id"])] = true
			}
		}
	}
	return applies
}

func singleOption(e *Entity) string {
	id := ""
	for _, v := range list(e.Specification["states"]) {
		row := obj(v)
		if row["role"] == "alternative" || row["role"] == "target" {
			if id != "" {
				return ""
			}
			id = str(row["id"])
		}
	}
	return id
}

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
				if pin, exists := d["state"]; exists {
					id := str(pin)
					s := contractState(e, id, "")
					if id == "" || (s["role"] != "target" && s["role"] != "alternative") || !acceptanceScope(e, id)[str(d["requirement"])] {
						return fmt.Errorf("invalid state or inapplicable obligation for %s", str(d["requirement"]))
					}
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
	if ledger == "evidence" || ledger == "approvals" {
		agreement := ledger == "approvals" && slices.ContainsFunc(list(e.Specification["approvalRequirements"]), func(v any) bool {
			return obj(v)["id"] == entry["requirement"] && obj(v)["purpose"] == "Agreement"
		})
		if agreement && entry["state"] != nil {
			return errors.New("agreement approval applies to the revision")
		}
		if !agreement && entry["state"] == nil {
			id := singleOption(e)
			if id == "" {
				return errors.New("acceptance needs an explicit target or alternative state")
			}
			entry["state"] = id
		}
	}
	history := list(e.Governance[ledger])
	e.Governance[ledger] = append(history, entry)
	if err := validateExternal(e); err != nil {
		e.Governance[ledger] = history
		return err
	}
	return nil
}
