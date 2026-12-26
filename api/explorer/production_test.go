package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

const productionOrders = "Contract/orders/1.0.0"
const productionPartial = "Contract/orders-data-modernization/0.9.0"

func TestProductionSelections(t *testing.T) {
	c := sample(t)
	e := c[productionOrders]
	partial := c[productionPartial]
	seedGovernance(e)
	seedGovernance(partial)
	stamp := time.Now()
	active, err := statePins(c, e, contractState(e, "S2", ""), stamp)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := validateUnion(c, active, active); err != nil {
		t.Fatal(err)
	}
	target := contractState(partial, "target", "")
	if preview, _, _, err := previewProduction(c, partial, target, active, stamp); err == nil || !strings.Contains(err.Error(), "superseded") || len(preview) == 0 {
		t.Fatal("missing historical preview restriction", err)
	}
	delete(partial.Lifecycle, "supersededBy")
	preview, previous, affected, err := previewProduction(c, partial, target, active, stamp.Add(time.Second))
	if err != nil {
		t.Fatal(err)
	}
	if len(previous) != 2 || len(preview) != len(active) || !slices.Contains(affected, "Application/orders#api") {
		t.Fatal(previous, affected)
	}
	links, err := productionLinks(c, preview)
	if err != nil {
		t.Fatal(err)
	}
	has := func(from, to, field, want string) bool {
		return slices.ContainsFunc(links, func(edge doc) bool {
			return edge["from"] == preview["Application/orders#"+from]["pin"] && edge["to"] == preview["Application/orders#"+to]["pin"] && edge[field] == want
		})
	}
	if !has("api", "db", "output", "writer") || !has("batch", "db", "output", "reader") || !has("api", "db", "protocol", "tcp") || has("api", "db", "protocol", "oracle") {
		t.Fatal("stale cross-boundary link", links)
	}
	for key, p := range preview {
		if key == "Application/orders#db" || key == "Application/orders#batch" {
			if p["contract"] != productionPartial {
				t.Fatal(p)
			}
		} else if p["pin"] != active[key]["pin"] {
			t.Fatal(p)
		}
	}
	if _, _, _, err := previewProduction(c, e, contractState(e, "S3", ""), preview, stamp); err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := previewProduction(c, e, contractState(e, "S4", ""), active, stamp); err == nil {
		t.Fatal("accepted alternative")
	}
	delete(active, "Application/orders#api")
	if _, _, _, err := previewProduction(c, partial, target, active, stamp.Add(time.Second)); err == nil {
		t.Fatal("unresolved external accepted")
	}
	partial.Governance["evidence"] = []any{}
	if len(acceptanceIssues(partial)) == 0 {
		t.Fatal("missing results undetected")
	}
}

func TestBankingPartitionPlan(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking-msk/1.0.0"]
	base := contractState(e, "p3", "")
	p3 := copyState(contractState(c["Contract/banking/1.0.0"], "p3", ""))
	p3["role"] = "baseline"
	if !bytes.Equal(raw(comparableState(base)), raw(comparableState(p3))) {
		t.Fatal("partition plan must start at unchanged Banking P3")
	}
	changes := stateComparison(e, base, contractState(e, "target", ""))["changes"].([]doc)
	if len(changes) != 1 || str(changes[0]["field"]) != "representations[transaction-completed].configuration.partitions" ||
		number(changes[0]["before"]) != 12 || number(changes[0]["after"]) != 24 {
		t.Fatalf("unexpected MSK diff %v", changes)
	}
}

func TestProductionDiff(t *testing.T) {
	c := sample(t)
	e := c["Contract/banking/1.0.0"]
	from, to := contractState(e, "p3", ""), contractState(e, "p4", "")
	changes := stateComparison(e, from, to)["changes"].([]doc)
	if len(changes) != 1 || !slices.ContainsFunc(changes, func(d doc) bool {
		return strings.HasSuffix(str(d["field"]), "consumerGroup") && d["before"] != d["after"]
	}) {
		t.Fatalf("group diff %v", changes)
	}
	if responsibility(doc{"id": "old", "subjects": []any{"Application/orders#api"}}) != responsibility(doc{"id": "new", "subjects": []any{"Application/orders#api"}}) {
		t.Fatal("rename broke responsibility")
	}
}

func TestProductionPromotionsHTTP(t *testing.T) {
	base := os.Getenv("EXPLORER_API")
	if base == "" || os.Getenv("ISOLATED_RECORD_TEST") != "1" {
		t.Skip("disposable database only")
	}
	base = historicalFixture(t)
	endpoint := base + "/api/entities/" + productionPartial
	client := &http.Client{Timeout: 10 * time.Second}
	request := func(path string, body doc) (int, doc) {
		method := "GET"
		if body != nil {
			method = "PUT"
		}
		r, err := http.NewRequest(method, endpoint+path, bytes.NewReader(raw(body)))
		if err != nil {
			return 0, doc{"error": err.Error()}
		}
		res, err := client.Do(r)
		if err != nil {
			return 0, doc{"error": err.Error()}
		}
		defer res.Body.Close()
		var result doc
		if err := json.NewDecoder(res.Body).Decode(&result); err != nil {
			return 0, doc{"error": err.Error()}
		}
		return res.StatusCode, result
	}
	status, record := request("", nil)
	if status != 200 {
		t.Fatal(record)
	}
	status, preview := request("/production?state=target", nil)
	if status != 200 || len(list(preview["issues"])) == 0 {
		t.Fatal("missing superseded warning", preview)
	}
	if code, _ := request("/production", doc{"expected": obj(record["audit"])["sequence"], "state": "target", "sequence": preview["sequence"], "previous": preview["previous"]}); code != 409 {
		t.Fatal("accepted historical revision", code)
	}
	// Only the disposable end-to-end store receives this independent fixture.
	ctx := context.Background()
	_, err := db.Exec(ctx, `INSERT INTO atlas_records(body) SELECT jsonb_set(body #- '{lifecycle,supersededBy}', '{id}', '"active-partial"') FROM atlas_records WHERE kind='Contract' AND id='orders-data-modernization' AND version='0.9.0'`)
	if err != nil {
		t.Fatal(err)
	}
	endpoint = base + "/api/entities/Contract/active-partial/0.9.0"
	priorSequence := preview["sequence"]
	status, preview = request("/production?state=target", nil)
	if status != 200 || preview["sequence"] != priorSequence || len(list(preview["issues"])) != 0 || len(list(preview["history"])) == 0 {
		t.Fatal(status, preview)
	}
	oldStamp := str(obj(list(preview["history"])[0])["effectiveAt"])
	body := doc{"expected": obj(record["audit"])["sequence"], "state": "target", "sequence": preview["sequence"], "previous": preview["previous"]}
	responses := make(chan string, 2)
	for range 2 {
		go func() { code, d := request("/production", body); responses <- fmt.Sprintf("%d:%v", code, d["error"]) }()
	}
	pair := []string{<-responses, <-responses}
	slices.Sort(pair)
	if !strings.HasPrefix(pair[0], "200:") || !strings.HasPrefix(pair[1], "409:") {
		t.Fatal(pair)
	}
	status, prior := request("/production?asOf="+url.QueryEscape(oldStamp), nil)
	if status != 200 || !bytes.Equal(raw(prior["active"]), raw(preview["active"])) {
		t.Fatal("history diverged", prior)
	}
	status, latest := request("/production", nil)
	if status != 200 || number(latest["sequence"]) != number(preview["sequence"])+1 {
		t.Fatal(latest)
	}
}

func TestBankingPreviewLinks(t *testing.T) {
	c := sample(t)
	for _, tc := range []struct {
		id, state string
		count     int
	}{{"banking", "p2", 8}, {"banking", "p3", 9}, {"operations", "S1", 0}} {
		e := c["Contract/"+tc.id+"/1.0.0"]
		pins, err := statePins(c, e, contractState(e, tc.state, ""), time.Now())
		if err != nil {
			t.Fatal(err)
		}
		eff, err := c.effective(e.Key())
		if err != nil {
			t.Fatal(err)
		}
		state := contractState(&Entity{Specification: eff.Specification}, tc.state, "")
		count := 0
		links, err := productionLinks(c, pins)
		if err != nil {
			t.Fatal(err)
		}
		for _, l := range links {
			if l["type"] != "connectivity" {
				continue
			}
			count++
			prefix := e.Key() + "#" + tc.state + "/"
			want := connection(t, state, strings.TrimPrefix(str(l["from"]), prefix), strings.TrimPrefix(str(l["to"]), prefix))
			if want == nil || want["origin"] != l["connectivityOrigin"] {
				t.Fatal("unexpected path", l)
			}
			for _, field := range []string{"protocol", "port", "transport", "authentication", "encryption", "evidence"} {
				if !reflect.DeepEqual(l[field], want[field]) {
					t.Errorf("%s differs: %v vs %v", field, l, want)
				}
			}
			if strings.HasSuffix(str(l["to"]), "/msk") && (number(l["port"]) != 9098 || l["authentication"] != "IAM") {
				t.Errorf("missing MSK properties: %v", l)
			}
		}
		if count != tc.count {
			t.Errorf("%s connections %d want %d", tc.state, count, tc.count)
		}
	}
}
