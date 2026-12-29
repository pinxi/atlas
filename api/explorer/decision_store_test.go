package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

func TestDecisionStorage(t *testing.T) {
	api := isolatedDecisionAPI(t)
	ctx := context.Background()
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	graph := func(query string) []string {
		t.Helper()
		session := api.store.graph.NewSession(ctx, neo4j.SessionConfig{})
		defer session.Close(ctx)
		result, err := session.Run(ctx, query, nil)
		check(err)
		var details []string
		for result.Next(ctx) {
			details = append(details, result.Record().Values[0].(string))
		}
		check(result.Err())
		return details
	}
	const clear = "MATCH (n:AtlasDecision) DETACH DELETE n"
	graph(clear)
	defer graph(clear)
	routes := api.routes()
	call := func(action string, request doc, status int) doc {
		t.Helper()
		verb := "POST"
		if request == nil {
			verb = "GET"
		}
		path := strings.TrimSuffix("/api/decisions/"+action, "/")
		req := httptest.NewRequest(verb, path, bytes.NewReader(raw(request)))
		w := httptest.NewRecorder()
		routes.ServeHTTP(w, req)
		var result doc
		check(json.Unmarshal(w.Body.Bytes(), &result))
		if w.Code != status {
			t.Fatalf("%s: expected %d, got %d (%v)", action, status, w.Code, result["error"])
		}
		return result
	}
	// Start the isolated journal before the example releases so we can
	// exercise their full lifecycle through the write API below.
	check(api.store.appendDecision(ctx, 0, decisionSeed(sample(t))))
	checkExplorerSummary(t, &api.store)
	first := call("", nil, 200)
	catalog := call("catalog", nil, 200)
	if !reflect.DeepEqual(catalog["edges"], first["edges"]) || len(list(catalog["schema"])) != len(decisionRules) {
		t.Fatal("Data Explorer is out of sync with the selected architecture")
	}
	// A fresh prototype seed can have a different Blueprint pin even at the
	// same journal sequence and edge count. Also verify normal reads repair it.
	seed, err := api.store.decisionHistory(ctx, fullJournal)
	check(err)
	repinned := deepDecision(seed[0])
	const ordersAPI = "Application/orders#api"
	const upgraded = "Blueprint/kubernetes-workload/1.1.0"
	const pins = "MATCH (:AtlasDecision {id:'Application/orders#api'})-[r:BINDS_TO]->(b:AtlasDecision) WHERE r.field = 'blueprint' RETURN b.id"
	repinned.Current.Implementations[ordersAPI]["blueprint"] = upgraded
	check(api.store.projectDecision(ctx, repinned))
	if !slices.Equal(graph(pins), []string{upgraded}) {
		t.Fatal("projection skipped a same-count Blueprint pin change")
	}
	_, err = api.store.decisionHistory(ctx, fullJournal)
	check(err)
	if !slices.Equal(graph(pins), []string{str(seed[0].Current.Implementations[ordersAPI]["blueprint"])}) {
		t.Fatal("journal did not restore the released Blueprint pin")
	}
	req := doc{"sequence": 1, "baseline": 1, "contract": decisionExample("orders-reporting-isolation")}
	preview := call("preview", req, 200)
	saved := call("save", req, 200)
	call("save", req, 409)
	req["sequence"], req["contract"] = 2, saved["contract"]
	built := call("build", req, 200)
	req["sequence"], req["contract"] = 3, deepDecision(obj(built["contract"]))
	call("save", req, 400)
	call("release", req, 400)
	obj(req["contract"])["name"] = "Changed after Build"
	call("validate", req, 400)
	req["contract"] = built["contract"]
	validated := call("validate", req, 200)
	for i, response := range []doc{preview, saved, built, validated} {
		status := []string{"Assess", "Assess", "Build", "Validate"}[i]
		if obj(obj(response["contract"])["lifecycle"])["status"] != status || !reflect.DeepEqual(response["current"], first["current"]) || reflect.DeepEqual(response["target"], first["current"]) {
			t.Fatalf("%s must preserve production and return the proposed selection", status)
		}
	}
	req["sequence"], req["contract"] = 4, validated["contract"]
	released := call("release", req, 200)
	// Production gains the released Contract in addition to the proposed
	// architecture. A preview must never record its provisional status.
	if !reflect.DeepEqual(released["current"], released["target"]) || !reflect.DeepEqual(call("4", nil, 200)["current"], first["current"]) || !reflect.DeepEqual(call("5", nil, 200)["changes"], preview["changes"]) {
		t.Fatal("release or replay changed the agreed selection")
	}
	for _, field := range []string{"bindings", "implementations", "origins", "scopes"} {
		if !reflect.DeepEqual(obj(released["current"])[field], obj(preview["target"])[field]) {
			t.Fatalf("release changed the proposed %s", field)
		}
	}
	req["sequence"] = 5
	call("release", req, 400)
	req["baseline"], req["contract"] = 5, decisionExample("enterprise-database-change")
	call("build", req, 422)
	history, err := api.store.decisionHistory(ctx, fullJournal)
	check(err)
	if len(history) != 5 || api.store.appendDecision(ctx, 4, history[4]) != stale || api.store.appendDecision(ctx, 6, history[4]) != stale {
		t.Fatal("accepted stale or skipped sequence")
	}
	var expected []string
	for _, edge := range decisionEdges(history[4].Current) {
		expected = append(expected, string(raw(edge)))
	}
	slices.Sort(expected)
	for i := 0; i < 2; i++ {
		if i == 1 {
			graph(clear)
			_, err = api.store.decisionHistory(ctx, fullJournal)
			check(err)
		}
		rows := graph("MATCH (:AtlasDecision)-[r]->(:AtlasDecision) RETURN r.details")
		slices.Sort(rows)
		if len(rows) == 0 || !slices.Equal(rows, expected) {
			t.Fatalf("projection %d has %d relationships, expected %d with matching properties", i, len(rows), len(expected))
		}
	}
	// Only the required checks survive replay. Actual results stay external.
	req = doc{"sequence": 5, "baseline": 5, "contract": decisionExample("messaging-compatible-provider")}
	built = call("build", req, 200)
	req["contract"], req["sequence"] = built["contract"], 6
	validated = call("validate", req, 200)
	// Both changes validate against the original MSK pin. Only the first may
	// replace it. Release must recheck even a previously validated selection.
	parallel := doc{"sequence": 7, "baseline": 7, "contract": decisionExample("messaging-partitions")}
	parallel["contract"], parallel["sequence"] = call("build", parallel, 200)["contract"], 8
	parallel["contract"], parallel["sequence"] = call("validate", parallel, 200)["contract"], 10
	req["contract"], req["sequence"] = validated["contract"], 9
	released = call("release", req, 200)
	call("release", parallel, 422)
	afterConflict := call("", nil, 200)
	if number(afterConflict["sequence"]) != 10 || !reflect.DeepEqual(afterConflict["current"], released["current"]) {
		t.Fatal("a conflicting release changed production")
	}
	for _, r := range []doc{built, validated, released, call("10", nil, 200)} {
		rows := list(r["reviews"])
		if len(rows) != 1 || obj(rows[0])["status"] != "Reassess" || len(list(obj(rows[0])["criteria"])) == 0 || obj(rows[0])["reference"] != nil {
			t.Fatalf("requirement failed to replay: %v", rows)
		}
	}
	// A historical scenario keeps its original delta after release and
	// supersedes its example and earlier phases in Roadmap.
	roadmap := call("roadmap", nil, 200)
	count := 0
	for _, v := range list(roadmap["entries"]) {
		entry := obj(v)
		contract := obj(entry["contract"])
		if contract["id"] == "orders-reporting-isolation" {
			count++
			if obj(contract["lifecycle"])["status"] != "Released" || !reflect.DeepEqual(entry["changes"], preview["changes"]) {
				t.Fatal("roadmap changed the released delta")
			}
		}
	}
	if count != 1 {
		t.Fatalf("found %d roadmap entries for one version", count)
	}
	testUnifiedWrites(t, api)
	checkExplorerSummary(t, &api.store)
	// Release the catalog examples on top of the upgraded MSK and Orders selections.
	for _, c := range fixtureContracts(decisionFixtureData()["releases"], "Assess") {
		before := call("", nil, 200)
		req := doc{"sequence": before["sequence"], "contract": c}
		for _, action := range []string{"save", "build", "validate", "release"} {
			r := call(action, req, 200)
			if len(list(r["issues"])) != 0 || obj(obj(r["contract"])["lifecycle"])["status"] != decisionStages[action] {
				t.Fatal(c["id"], action, r["issues"])
			}
			if action != "release" && !reflect.DeepEqual(r["current"], before["current"]) {
				t.Fatal("an unreleased adoption changed production", c["id"])
			}
			req["sequence"], req["contract"] = r["sequence"], r["contract"]
		}
		replay := call(strconv.Itoa(contractSequence(req["sequence"])), nil, 200)
		if !reflect.DeepEqual(replay["beforeRelease"], before["current"]) || len(list(replay["changes"])) == 0 {
			t.Fatal("incorrect released comparison", c["id"])
		}
	}
	if got := graph(`MATCH (:AtlasDecision {id:'Application/orders#api'})-[r:BINDS_TO]->(b) WHERE r.access='invoke' RETURN b.id ORDER BY b.id`); !slices.Equal(got, []string{"Application/billing#api", "Application/fraud#api"}) {
		t.Fatal("missing independent checkout calls", got)
	}
	if got := graph(`MATCH (a)-[r:REQUIRES]->(:AtlasDecision {id:'Information/fraud-alert'}) WHERE r.field='consumes' RETURN a.id ORDER BY a.id`); !slices.Equal(got, []string{"Application/operations#triage", "Application/orders#review"}) {
		t.Fatal("incorrect alert subscriptions", got)
	}
	// Rebuild Atlas's own model from its journal. Both stores manage the
	// same Information, but only the API publishes it to the Explorer.
	before := call("", nil, 200)
	graph(clear)
	rebuilt := call("", nil, 200)
	if before["sequence"] != rebuilt["sequence"] || !reflect.DeepEqual(before["current"], rebuilt["current"]) {
		t.Fatal("projection recovery changed the authoritative catalog")
	}
	got := graph(`MATCH (c)-[r:PROVIDES]->(:AtlasDecision {id:'Information/architecture-catalog'})
		WHERE r.field IN ['manages','produces']
		RETURN c.id + ' ' + r.field + ' ' + coalesce(r.role, r.visibility) ORDER BY c.id`)
	if !slices.Equal(got, []string{"Application/atlas#api produces private", "Application/atlas#graph manages projection", "Application/atlas#journal manages authoritative"}) {
		t.Fatal("incorrect Architecture Catalog responsibilities after rebuild", got)
	}
	// The journal answers and accepts changes while the graph is unreachable.
	// The next read with a working graph catches up.
	graph(clear)
	reachable := api.store.graph
	api.store.graph, err = neo4j.NewDriverWithContext("bolt://127.0.0.1:1", neo4j.NoAuth())
	check(err)
	defer api.store.graph.Close(ctx)
	if offline := call("", nil, 200); !reflect.DeepEqual(offline["current"], rebuilt["current"]) {
		t.Fatal("a graph outage changed the catalog")
	}
	offline := call("save", doc{"sequence": rebuilt["sequence"], "contract": decisionExample("market-risk-gpu")}, 200)
	api.store.graph = reachable
	call("", nil, 200)
	if got := graph("MATCH (n:AtlasDecision) RETURN DISTINCT toString(n.sequence)"); !slices.Equal(got, []string{fmt.Sprint(offline["sequence"])}) {
		t.Fatal("the graph did not catch up after an outage", got)
	}
}

// Check the single-revision seed and a journal containing Contract transitions
// and record edits. Only the head can carry a full architecture in the summary.
func checkExplorerSummary(t *testing.T, store *atlasStore) {
	t.Helper()
	full, err := store.readDecisionJournal(t.Context(), fullJournal)
	if err != nil {
		t.Fatal(err)
	}
	summary, err := store.readDecisionJournal(t.Context(), explorerSummary)
	if err != nil {
		t.Fatal(err)
	}
	if len(summary) != len(full) || len(summary) == 0 {
		t.Fatalf("summary has %d revisions, journal has %d", len(summary), len(full))
	}
	for _, rev := range summary[:len(summary)-1] {
		if !reflect.DeepEqual(rev.Current, architecture{}) {
			t.Fatalf("summary loaded historical architecture at sequence %d", rev.Sequence)
		}
	}
	const date = "2026-12-01"
	if !reflect.DeepEqual(explorerResponse(summary, date), explorerResponse(full, date)) {
		t.Fatal("Explorer response differs from full journal")
	}
}

func testUnifiedWrites(t *testing.T, api *atlasAPI) {
	routes := api.routes()
	request := func(method, path string, body doc, status int) any {
		t.Helper()
		w := httptest.NewRecorder()
		routes.ServeHTTP(w, httptest.NewRequest(method, "/api/"+path, bytes.NewReader(raw(body))))
		if w.Code != status {
			t.Fatalf("%s %s expected %d, got %d %.160s", method, path, status, w.Code, w.Body.String())
		}
		var d any
		if err := json.Unmarshal(w.Body.Bytes(), &d); err != nil {
			t.Fatal(err)
		}
		return d
	}
	get := func(path string) doc { return obj(request("GET", path, nil, 200)) }
	index := get("explorer")
	if !reflect.DeepEqual(index, get("decisions")) || !reflect.DeepEqual(index["records"], request("GET", "entities", nil, 200)) || !reflect.DeepEqual(index["records"], get("decisions/catalog")["records"]) {
		t.Fatal("catalog differs across routes")
	}
	if get("entities/Application/orders")["key"] != "Application/orders" || obj(get("entities/Contract/market-risk-gpu/1")["lifecycle"])["status"] != "Assess" || obj(get("entities/Contract/orders-reporting-isolation/1")["lifecycle"])["status"] != "Released" {
		t.Fatal("wrong record identity or status")
	}
	const bp = "entities/Blueprint/private-api/1.1.0"
	seq := number(index["sequence"])
	original := get(bp)
	form := doc{"expected": seq, "metadata": doc{"purpose": "Internal API testing"}}
	request("PATCH", bp+"/metadata", form, 200)
	request("PATCH", bp+"/metadata", form, 409)
	spec := obj(original["specification"])
	text := render(spec)
	request("POST", bp+"/validate", doc{"expected": seq + 1, "yaml": strings.ReplaceAll(text, "Blueprint/compute/", "Blueprint/missing/")}, 400)
	obj(obj(spec["configuration"])["max"])["default"] = float64(11)
	spec["inputs"] = doc{"requirements": []any{"Policy/workload-security/2"}}
	edit := doc{"expected": seq + 1, "yaml": render(spec)}
	preview := obj(request("POST", bp+"/validate", edit, 200))
	if preview["effective"] == nil || reflect.DeepEqual(get(bp)["specification"], spec) {
		t.Fatal("invalid draft preview")
	}
	request("PUT", bp+"/specification", edit, 200)
	request("PUT", bp+"/specification", edit, 409)
	request("POST", bp+"/reviews", doc{"expected": seq + 2}, 405)
	record := get(bp)
	if record["governance"] != nil || !reflect.DeepEqual(record["specification"], spec) || obj(record["metadata"])["purpose"] != "Internal API testing" {
		t.Fatal("edit missing from journal")
	}
	after := get("explorer")
	if number(after["sequence"]) != seq+2 || !reflect.DeepEqual(after["history"], index["history"]) || !reflect.DeepEqual(obj(obj(after["current"])["records"])["Blueprint/private-api/1.1.0"], get("decisions/" + strconv.Itoa(int(seq)+2))["record"]) {
		t.Fatal("record edit lost or introduced a spurious Contract")
	}
}
