package main

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

var reviewDomains = []string{"Architecture", "Security", "Operations", "Engineering", "Business"}
var errEarlierReview = errors.New("effective date precedes the latest decision in this domain")
var ledgers = []string{"reviews", "certifications", "exceptions"}

func specDigest(e *Entity) string {
	raw, _ := json.Marshal(e.signedSpecification())
	return fmt.Sprintf("sha256:%x", sha256.Sum256(raw))
}

// Only invoked on fresh fixture imports. Subsequent edits must never re-sign old decisions.
func seedGovernance(e *Entity) {
	if isAgreement(e) {
		if e.Lifecycle["implementationStatus"] == "Accepted" && len(list(e.Governance["approvals"])) == 0 && len(list(e.Governance["evidence"])) == 0 {
			for _, k := range []string{"approvals", "evidence"} {
				field, party, decision, value := "approvalRequirements", "authority", "decision", "Approved"
				if k == "evidence" {
					field, party, decision, value = "evidenceRequirements", "issuer", "result", "Passed"
				}
				for _, row := range list(e.Specification[field]) {
					id := str(obj(row)["id"])
					entry := doc{"example": true, "requirement": id, "actor": obj(row)[party], decision: value, "recordedAt": "2026-12-14T12:00:00Z", "reference": "DEMO-" + e.ID + "-" + id, "specificationDigest": specDigest(e)}
					if k == "evidence" || obj(row)["purpose"] == "Acceptance" {
						entry["state"] = contractState(e, "", "target")["id"]
						if !acceptanceScope(e, str(entry["state"]))[id] {
							continue
						}
					}
					e.Governance[k] = append(list(e.Governance[k]), entry)
				}
			}
		}
		return
	}
	if e.Governance == nil {
		e.Governance = doc{}
	}
	if e.Governance["requiredDomains"] == nil {
		e.Governance["requiredDomains"] = []any{}
	}
	digest := specDigest(e)
	for _, key := range ledgers {
		if e.Governance[key] == nil {
			e.Governance[key] = []any{}
		}
		for _, x := range list(e.Governance[key]) {
			if d, ok := x.(doc); ok {
				d["specificationDigest"] = digest
			}
		}
	}
}

func validateDecision(d doc, ledger string, today time.Time) error {
	if !slices.Contains(reviewDomains, str(d["domain"])) {
		return errors.New("unknown governance domain")
	}
	if !slices.Contains([]string{"Approved", "Rejected", "In review", "Withdrawn"}, str(d["status"])) {
		return errors.New("unknown decision")
	}
	for field, limit := range map[string]int{"actor": 120, "reference": 160, "notes": 1200} {
		v := strings.TrimSpace(str(d[field]))
		if v == "" || len([]rune(v)) > limit {
			return fmt.Errorf("provide %s (up to %d characters)", field, limit)
		}
	}
	date, err := time.Parse(time.DateOnly, str(d["effectiveOn"]))
	if err != nil || date.After(today) {
		return errors.New("use a current or past effective date")
	}
	if ledger != "reviews" || str(d["reviewBy"]) != "" {
		due, err := time.Parse(time.DateOnly, str(d["reviewBy"]))
		if err != nil || !due.After(date) {
			return errors.New("provide a review date after the effective date")
		}
	}
	return nil
}

func validateGovernance(e *Entity) error {
	if isAgreement(e) {
		return validateExternal(e)
	}
	required, ok := e.Governance["requiredDomains"].([]any)
	if !ok {
		return errors.New("requiredDomains must be a list")
	}
	seen := map[string]bool{}
	for _, x := range required {
		domain := str(x)
		if !slices.Contains(reviewDomains, domain) || seen[domain] {
			return fmt.Errorf("invalid or duplicate approval domain %s", domain)
		}
		seen[domain] = true
	}
	for _, k := range ledgers {
		rows, ok := e.Governance[k].([]any)
		if !ok {
			return fmt.Errorf("%s must be a list", k)
		}
		latest := map[string]string{}
		for _, x := range rows {
			d, ok := x.(doc)
			if !ok {
				return errors.New("invalid governance entry")
			}
			recorded, err := time.Parse(time.RFC3339, str(d["recordedAt"]))
			if err != nil || !strings.HasPrefix(str(d["specificationDigest"]), "sha256:") {
				return errors.New("missing decision timestamp or specification digest")
			}
			if err = validateDecision(d, k, recorded); err != nil {
				return err
			}
			domain, day := str(d["domain"]), str(d["effectiveOn"])
			if latest[domain] > day {
				return errEarlierReview
			}
			latest[domain] = day
		}
	}
	return nil
}

func appendReview(e *Entity, body doc) error {
	if isAgreement(e) {
		return appendExternal(e, body)
	}
	ledger := "reviews"
	d := doc{"domain": "Architecture"}
	for k, x := range body {
		v, ok := x.(string)
		if !ok {
			return fmt.Errorf("expected text for %s", k)
		}
		switch k {
		case "type":
			switch v {
			case "review":
			case "certification":
				ledger = "certifications"
			case "exception":
				ledger = "exceptions"
			default:
				return errors.New("unknown evidence type")
			}
		case "domain", "status", "actor", "effectiveOn", "reviewBy", "reference", "notes":
			d[k] = strings.TrimSpace(v)
		default:
			return fmt.Errorf("unknown review field %s", k)
		}
	}
	now := time.Now().UTC()
	if err := validateDecision(d, ledger, now); err != nil {
		return err
	}
	history := list(e.Governance[ledger])
	if prev := latestDecision(history, str(d["domain"])); prev != nil && str(prev["effectiveOn"]) > str(d["effectiveOn"]) {
		return errEarlierReview
	}
	d["recordedAt"] = now.Format(time.RFC3339Nano)
	d["specificationDigest"] = specDigest(e)
	e.Governance[ledger] = append(history, d)
	return nil
}

func latestDecision(history []any, domain string) doc {
	for i := len(history) - 1; i >= 0; i-- {
		if d, ok := history[i].(doc); ok && d["domain"] == domain {
			return d
		}
	}
	return nil
}

func decisionStatus(d doc, digest, today string) string {
	if d == nil {
		return "Not reviewed"
	}
	if d["specificationDigest"] != digest {
		return "Specification changed"
	}
	if due := str(d["reviewBy"]); d["status"] == "Approved" && due != "" && due < today {
		return "Expired"
	}
	return str(d["status"])
}

// dependencyPaths returns one reproducible shortest traversal per reachable record.
// Implementations already have a scoped identity. Only anchor links that originate
// outside a state to that scope, so common entities never bridge states.
func dependencyPaths(c Catalog, edges []Edge, start string, reverse bool) []doc {
	type hop struct{ to, via string }
	// Report affected application revisions through the exact realizing selection.
	// They are terminal evidence, never a bridge to another contract.
	subjects := map[string][]string{}
	adj := map[string][]hop{}
	for _, e := range edges {
		switch e.Relationship {
		case "COMPRISES", "INCLUDES", "REQUIRES", "SPECIALIZES", "IMPLEMENTS", "SPECIFIES", "BINDS_TO", "CONNECTS_TO", "CONSUMES":
		default:
			continue
		}
		a, b, via := e.From, e.To, ""
		if scope := str(e.Properties["scope"]); reverse && scope != "" && strings.HasPrefix(a, scope+"/") && e.Relationship == "SPECIFIES" {
			if app, _, ok := strings.Cut(b, "#"); ok && c[app] != nil {
				subjects[a] = append(subjects[a], b)
			}
		}
		if scope := str(e.Properties["scope"]); scope != "" && scope != a && e.Relationship != "COMPRISES" && !strings.HasPrefix(a, scope+"/") {
			a, via = scope, a
		}
		if reverse {
			a, b = b, a
		}
		adj[a] = append(adj[a], hop{b, via})
	}
	seen := map[string]bool{start: true}
	queue := [][]string{{start}}
	results := []doc{}
	reported := map[string]bool{}
	for len(queue) > 0 {
		path := queue[0]
		queue = queue[1:]
		links := adj[path[len(path)-1]]
		slices.SortFunc(links, func(a, b hop) int {
			if a.to == b.to {
				return strings.Compare(a.via, b.via)
			}
			return strings.Compare(a.to, b.to)
		})
		for _, link := range links {
			if seen[link.to] {
				continue
			}
			seen[link.to] = true
			next := slices.Clone(path)
			if link.via != "" {
				next = append(next, link.via)
			}
			next = append(next, link.to)
			queue = append(queue, next)
			for _, subject := range slices.Sorted(slices.Values(subjects[link.to])) {
				app, _, _ := strings.Cut(subject, "#")
				if !reported[app] && app != start {
					reported[app] = true
					results = append(results, doc{"key": app, "path": append(slices.Clone(next), subject, app)})
				}
			}
			if c[link.to] != nil && !reported[link.to] {
				reported[link.to] = true
				results = append(results, doc{"key": link.to, "path": next})
			}
		}
	}
	return results
}

// Follow consumers from a specific provider selection. The owning Contract
// is the context for this query, not an affected consumer.
func implementationImpact(c Catalog, edges []Edge, key, state, id string) []doc {
	paths := dependencyPaths(c, edges, key+"#"+state+"/"+id, true)
	return slices.DeleteFunc(paths, func(p doc) bool { return p["key"] == key })
}

func impact(c Catalog, edges []Edge, key string) any {
	return dependencyPaths(c, edges, key, true)
}

func eligibility(c Catalog, edges []Edge, key string) doc {
	return eligibilityAt(c, edges, key, time.Now().UTC().Format(time.DateOnly))
}

func eligibilityAt(c Catalog, edges []Edge, key, today string) doc {
	findings := []doc{}
	if c[key] != nil && c[key].Kind == "Contract" {
		for _, msg := range orphanIssues(c[key]) {
			findings = append(findings, doc{"message": msg, "advisory": true, "path": []string{key}})
		}
	}
	domains := []doc{}
	overall := "Not required"
	rank := map[string]int{"Not required": 0, "Approved": 1, "Not reviewed": 2, "In review": 3, "Specification changed": 4, "Expired": 5, "Withdrawn": 6, "Rejected": 7}
	paths := append([]doc{{"key": key, "path": []string{key}}}, dependencyPaths(c, edges, key, false)...)
	for _, p := range paths {
		e := c[str(p["key"])]
		digest := specDigest(e)
		g := e.Governance
		if e.Kind == "Product" {
			if len(refs(e.Specification["provides"])) == 0 {
				findings = append(findings, doc{"message": e.Name + " has no declared capabilities. Support is unknown.", "product": e.Key(), "path": p["path"], "advisory": true})
			}
			if e.Lifecycle["current"] != true {
				for _, current := range c {
					if current.Kind == "Product" && current.ID == e.ID && current.Lifecycle["current"] == true {
						findings = append(findings, doc{"message": fmt.Sprintf("%s is pinned to %s. Current declaration is %s.", e.Name, e.Version, current.Version), "product": e.Key(), "current": current.Key(), "path": p["path"], "advisory": true})
						break
					}
				}
			}
		}
		add := func(domain, category, status string, d doc) {
			if status == "Approved" {
				return
			}
			f := doc{"message": fmt.Sprintf("%s %s · %s", domain, category, status), "path": p["path"]}
			if d != nil {
				f["evidence"] = d
			}
			if waiver := latestDecision(list(g["exceptions"]), domain); !isAgreement(e) && decisionStatus(waiver, digest, today) == "Approved" {
				f["exception"] = waiver
			}
			findings = append(findings, f)
		}
		if isAgreement(e) {
			for _, item := range list(e.Specification["approvalRequirements"]) {
				obligation := obj(item)
				if obligation["purpose"] != "Agreement" {
					continue
				}
				status := "Not reviewed"
				var decision doc
				for _, entry := range list(g["approvals"]) {
					if d := obj(entry); d["requirement"] == obligation["id"] && d["specificationDigest"] == digest {
						status, decision = str(d["decision"]), d
					}
				}
				if p["key"] == key {
					domains = append(domains, doc{"domain": obligation["domain"], "status": status, "requirement": obligation["id"]})
					if rank[status] > rank[overall] {
						overall = status
					}
				}
				add(str(obligation["domain"]), str(obligation["id"]), status, decision)
			}
			continue
		}
		for _, v := range list(g["requiredDomains"]) {
			domain := str(v)
			d := latestDecision(list(g["reviews"]), domain)
			status := decisionStatus(d, digest, today)
			if p["key"] == key {
				domains = append(domains, doc{"domain": domain, "status": status})
				if rank[status] > rank[overall] {
					overall = status
				}
			}
			add(domain, "review", status, d)
		}
		for _, domain := range reviewDomains {
			if d := latestDecision(list(g["certifications"]), domain); d != nil {
				add(domain, "certification", decisionStatus(d, digest, today), d)
			}
		}
	}
	return doc{"approvalStatus": overall, "eligible": len(findings) == 0, "findings": findings, "specificationDigest": specDigest(c[key]), "domains": domains}
}
