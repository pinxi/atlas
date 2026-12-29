package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/neo4j/neo4j-go-driver/v5/neo4j"
)

// Pause before JSON encoding so the response must retain its original snapshot.
type pausedExplorerWriter struct {
	*httptest.ResponseRecorder
	entered chan struct{}
	resume  chan struct{}
}

func (w *pausedExplorerWriter) WriteHeader(code int) {
	close(w.entered)
	<-w.resume
	w.ResponseRecorder.WriteHeader(code)
}

func TestDecisionConcurrentRelease(t *testing.T) {
	api := isolatedDecisionAPI(t)
	handler := api.routes()
	ctx := context.Background()
	session := api.store.graph.NewSession(ctx, neo4j.SessionConfig{})
	defer session.Close(ctx)
	clear := func() {
		result, err := session.Run(ctx, "MATCH (n:AtlasDecision) DETACH DELETE n", nil)
		if err == nil {
			_, err = result.Consume(ctx)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	clear()
	defer clear()
	if err := api.store.appendDecision(ctx, 0, decisionSeed(sample(t))); err != nil {
		t.Fatal(err)
	}
	call := func(action string, body doc) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/api/explorer", nil)
		if body != nil {
			req = httptest.NewRequest(http.MethodPost, "/api/decisions/"+action, bytes.NewReader(raw(body)))
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		return w
	}
	decode := func(w *httptest.ResponseRecorder) doc {
		t.Helper()
		var out doc
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		if w.Code != 200 {
			t.Fatalf("unexpected HTTP %d: %v", w.Code, out["error"])
		}
		return out
	}

	// Two validated revisions compete against the same journal head.
	seq := 1
	var candidates []doc
	for _, id := range []string{"messaging-compatible-provider", "messaging-partitions"} {
		contract := decisionExample(id)
		for _, action := range []string{"build", "validate"} {
			out := decode(call(action, doc{"sequence": seq, "contract": contract}))
			seq, contract = contractSequence(out["sequence"]), obj(out["contract"])
		}
		candidates = append(candidates, doc{"contract": contract})
	}
	slow := &pausedExplorerWriter{httptest.NewRecorder(), make(chan struct{}), make(chan struct{})}
	var workers sync.WaitGroup
	resume := sync.OnceFunc(func() { close(slow.resume) })
	defer workers.Wait()
	defer resume()
	workers.Go(func() {
		handler.ServeHTTP(slow, httptest.NewRequest(http.MethodGet, "/api/explorer", nil))
	})
	deadline := time.After(15 * time.Second)
	select {
	case <-slow.entered:
	case <-deadline:
		t.Fatal("Explorer did not reach response encoding")
	}
	responses := make(chan *httptest.ResponseRecorder, 2)
	next := func() *httptest.ResponseRecorder {
		t.Helper()
		select {
		case w := <-responses:
			return w
		case <-deadline:
			t.Fatal("paused Explorer response blocked another request")
			return nil
		}
	}
	workers.Go(func() { responses <- call("", nil) })
	before := decode(next())
	start := make(chan struct{})
	for _, request := range candidates {
		request["sequence"] = seq
		workers.Go(func() {
			<-start
			responses <- call("release", request)
		})
	}
	close(start)
	winner, loser := next(), next()
	if winner.Code == 409 {
		winner, loser = loser, winner
	}
	release := decode(winner)
	if loser.Code != 409 || contractSequence(release["sequence"]) != seq+1 {
		t.Fatalf("expected one release at %d and one stale conflict, got %v and HTTP %d", seq+1, release["sequence"], loser.Code)
	}
	resume()
	workers.Wait()
	old := decode(slow.ResponseRecorder)
	if contractSequence(old["sequence"]) != seq || !reflect.DeepEqual(old["current"], before["current"]) ||
		!reflect.DeepEqual(old["history"], before["history"]) || reflect.DeepEqual(old["current"], release["current"]) {
		t.Fatal("paused response failed to preserve the pre-release snapshot")
	}

	// Read storage directly so a subsequent API read cannot repair a stale graph.
	history, err := api.store.readDecisionJournal(ctx, fullJournal)
	if err != nil {
		t.Fatal(err)
	}
	var committed architecture
	if err := json.Unmarshal(raw(release["current"]), &committed); err != nil {
		t.Fatal(err)
	}
	if len(history) != seq+1 || !reflect.DeepEqual(history[seq].Current, committed) {
		t.Fatal("journal head does not match the sole successful release")
	}
	rows, err := session.Run(ctx, "MATCH (a:AtlasDecision)-[r]->(b:AtlasDecision) RETURN a.sequence, b.sequence, r.details", nil)
	if err != nil {
		t.Fatal(err)
	}
	var actual, expected []string
	for rows.Next(ctx) {
		values := rows.Record().Values
		if values[0] != int64(seq+1) || values[1] != int64(seq+1) {
			t.Fatal("graph still contains a stale sequence")
		}
		actual = append(actual, values[2].(string))
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	for _, edge := range decisionEdges(history[seq].Current) {
		expected = append(expected, string(raw(edge)))
	}
	slices.Sort(expected)
	slices.Sort(actual)
	if len(actual) == 0 || !slices.Equal(expected, actual) {
		t.Fatal("graph relationships differ from the committed journal")
	}
}
