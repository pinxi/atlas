package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"slices"
	"sync"
	"testing"
	"time"
)

// Match decisionHistory's embedded catalog and JSON round trip. Keep seeding
// and fixture serialization outside the timed loops.
func BenchmarkDecision(b *testing.B) {
	var entities []*Entity
	if err := json.Unmarshal(atlas, &entities); err != nil {
		b.Fatal(err)
	}
	catalog := Catalog{}
	for _, e := range entities {
		catalog[e.Key()] = e
	}
	history, err := initialDecisions(catalog)
	if err != nil {
		b.Fatal(err)
	}
	history = deepDecision(history)
	rows := make([][]byte, len(history))
	var size int64
	for i, rev := range history {
		rows[i] = raw(rev)
		size += int64(len(rows[i]))
	}
	b.Run("DecodeHistory", func(b *testing.B) {
		b.SetBytes(size)
		for b.Loop() {
			var decoded []decisionRevision
			for _, row := range rows {
				var rev decisionRevision
				if err := json.Unmarshal(row, &rev); err != nil {
					b.Fatal(err)
				}
				decoded = append(decoded, rev)
			}
		}
	})
	head := history[len(history)-1].Current
	b.Run("Edges", func(b *testing.B) {
		for b.Loop() {
			decisionEdges(head)
		}
	})
	b.Run("Catalog", func(b *testing.B) {
		for b.Loop() {
			searchDecisionCatalog(history, nil)
		}
	})
}

// Run in a disposable project with -benchtime=80x. Each iteration is one
// completed HTTP read. ns/op reflects throughput, p50 and p95 include queuing.
func BenchmarkExplorerHTTP(b *testing.B) {
	api := isolatedDecisionAPI(b)
	signals, err := newTelemetry(b.Context())
	if err != nil {
		b.Fatal(err)
	}
	if signals != nil {
		defer func() {
			if err := signals.shutdown(b.Context()); err != nil {
				b.Fatal(err)
			}
		}()
	}
	server := httptest.NewServer(signals.wrap(api.routes()))
	defer server.Close()
	client := server.Client()
	client.Timeout = 30 * time.Second
	url := server.URL + "/api/explorer"
	history, err := api.store.decisionHistory(b.Context(), fullJournal)
	if err != nil {
		b.Fatal(err)
	}
	seed := len(history)
	for _, sequence := range []int{seed, 3 * seed} {
		if sequence > seed {
			// Keep the selection and visible Contract history constant. Simulate
			// non-Contract revisions by repeating only the current snapshot.
			_, err := api.store.db.Exec(b.Context(), `INSERT INTO atlas_decisions(body)
     SELECT jsonb_build_object('sequence', n, 'current', body->'current', 'edited', 'Application/orders')
     FROM atlas_decisions CROSS JOIN generate_series($1::int+1,$2::int) n
     WHERE sequence=$1`, seed, sequence)
			if err != nil {
				b.Fatal(err)
			}
		}
		for _, readers := range []int{1, 8} {
			b.Run(fmt.Sprintf("sequence=%d/readers=%d", sequence, readers), func(b *testing.B) {
				// Warm the projection and check the actual response before timing.
				resp, err := client.Get(url)
				if err != nil {
					b.Fatal(err)
				}
				body, err := io.ReadAll(resp.Body)
				resp.Body.Close()
				var result struct{ Sequence int }
				if err != nil || resp.StatusCode != 200 || json.Unmarshal(body, &result) != nil || result.Sequence != sequence {
					b.Fatalf("warm-up status=%d sequence=%d read error=%v", resp.StatusCode, result.Sequence, err)
				}
				samples := make([]time.Duration, b.N)
				var wg sync.WaitGroup
				b.ResetTimer()
				for worker := range readers {
					wg.Go(func() {
						for i := worker; i < b.N; i += readers {
							start := time.Now()
							r, err := client.Get(url)
							if err != nil {
								b.Error(err)
								return
							}
							n, err := io.Copy(io.Discard, r.Body)
							r.Body.Close()
							samples[i] = time.Since(start)
							if err != nil || r.StatusCode != 200 || n != int64(len(body)) {
								b.Errorf("status=%d bytes=%d expected=%d err=%v", r.StatusCode, n, len(body), err)
								return
							}
						}
					})
				}
				wg.Wait()
				b.StopTimer()
				if b.Failed() {
					return
				}
				slices.Sort(samples)
				b.ReportMetric(float64(len(body)), "bytes/response")
				b.ReportMetric(float64(samples[(b.N-1)/2])/1e6, "p50-ms")
				b.ReportMetric(float64(samples[(95*b.N-1)/100])/1e6, "p95-ms")
				b.ReportMetric(0, "errors")
			})
		}
	}
}
