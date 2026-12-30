package main

import (
	"bytes"
	"context"
	"encoding/hex"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
	logspb "go.opentelemetry.io/proto/otlp/collector/logs/v1"
	metricspb "go.opentelemetry.io/proto/otlp/collector/metrics/v1"
	tracespb "go.opentelemetry.io/proto/otlp/collector/trace/v1"
	"google.golang.org/protobuf/proto"
)

func TestPreviewTelemetry(t *testing.T) {
	t.Setenv("ATLAS_PREVIEW", "atlas-preview-abcdef012345")
	t.Setenv("ATLAS_PREVIEW_PORT", "4318")
	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "")
	t.Setenv("ATLAS_API_IMAGE", strings.Repeat("a", 64))
	t.Setenv("ATLAS_WEB_IMAGE", "invalid")
	if _, err := previewResource(); err == nil || os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT") != "" {
		t.Fatal("invalid identity should disable export")
	}
	t.Setenv("ATLAS_WEB_IMAGE", strings.Repeat("b", 64))
	res, err := previewResource()
	if err != nil || os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT") != "http://host.docker.internal:4318" {
		t.Fatalf("preview endpoint unavailable: %v", err)
	}
	for key, expected := range map[attribute.Key]string{
		"service.name": "atlas-preview-api", "service.instance.id": os.Getenv("ATLAS_PREVIEW"),
		"atlas.api_image": os.Getenv("ATLAS_API_IMAGE"), "atlas.web_image": os.Getenv("ATLAS_WEB_IMAGE"),
	} {
		if value, ok := res.Set().Value(key); !ok || value.AsString() != expected {
			t.Errorf("incorrect preview resource %s", key)
		}
	}
}

func testTelemetry(t *testing.T, endpoint string) *telemetry {
	t.Helper()
	t.Setenv("OTEL_SDK_DISABLED", "false")
	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", endpoint)
	for _, signal := range []string{"TRACES", "METRICS", "LOGS"} {
		t.Setenv("OTEL_EXPORTER_OTLP_"+signal+"_ENDPOINT", endpoint+"/v1/"+strings.ToLower(signal))
	}
	t.Setenv("OTEL_TRACES_SAMPLER", "always_on")
	signals, err := newTelemetry(t.Context())
	if err != nil || signals == nil {
		t.Fatalf("initialize telemetry: %v", err)
	}
	return signals
}

func TestTelemetryOTLP(t *testing.T) {
	var mu sync.Mutex
	var traces tracespb.ExportTraceServiceRequest
	var logs logspb.ExportLogsServiceRequest
	var metrics metricspb.ExportMetricsServiceRequest
	receiver := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		data, err := io.ReadAll(r.Body)
		if err != nil || bytes.Contains(data, []byte("PRIVATE")) {
			t.Error("unreadable export or sensitive data in OTLP payload")
		}
		mu.Lock()
		defer mu.Unlock()
		var dest proto.Message
		switch r.URL.Path {
		case "/v1/traces":
			dest = &traces
		case "/v1/logs":
			dest = &logs
		case "/v1/metrics":
			dest = &metrics
		default:
			t.Errorf("unexpected endpoint %s", r.URL.Path)
			return
		}
		if err := (proto.UnmarshalOptions{Merge: true}).Unmarshal(data, dest); err != nil {
			t.Error(err)
		}
		w.Header().Set("Content-Type", "application/x-protobuf")
	}))
	defer receiver.Close()
	signals := testTelemetry(t, receiver.URL)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /test/{id}", func(w http.ResponseWriter, r *http.Request) {
		_, end := startPhase(r.Context(), "test.read")
		end(nil)
		w.Write([]byte("ok"))
	})
	mux.Handle("/api/", (&atlasAPI{}).routes())
	handler := signals.wrap(mux)
	for path, status := range map[string]int{"/test/PRIVATE?q=PRIVATE": 200, "/api/decisions/preview": 400} {
		method := "GET"
		if status == 400 {
			method = "POST"
		}
		req := httptest.NewRequest(method, path, strings.NewReader("PRIVATE"))
		req.Header.Set("Authorization", "Bearer PRIVATE")
		req.Header.Set("X-Atlas-Work", "PRIVATE")
		if status == 200 {
			req.Header.Set("X-Atlas-Work", "T-127@3")
		}
		req.Header.Set("traceparent", "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("status %d, want %d", w.Code, status)
		}
	}
	if err := signals.shutdown(t.Context()); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if !strings.Contains(traces.String(), "T-127@3") || !strings.Contains(logs.String(), "T-127@3") || strings.Contains(metrics.String(), "T-127@3") {
		t.Fatal("task pin must appear only in traces and logs")
	}
	ids := map[string][]byte{}
	for _, rs := range traces.ResourceSpans {
		for _, ss := range rs.ScopeSpans {
			for _, s := range ss.Spans {
				ids[s.Name] = s.SpanId
			}
		}
	}
	if len(ids["GET /test/{id}"]) != 8 || len(ids["POST /api/decisions/{action}"]) != 8 || len(ids["test.read"]) != 8 {
		t.Fatalf("missing spans: %v", ids)
	}
	var count int
	for _, rl := range logs.ResourceLogs {
		for _, sl := range rl.ScopeLogs {
			for _, l := range sl.LogRecords {
				count++
				if hex.EncodeToString(l.TraceId) != "0123456789abcdef0123456789abcdef" ||
					!(bytes.Equal(l.SpanId, ids["GET /test/{id}"]) || bytes.Equal(l.SpanId, ids["POST /api/decisions/{action}"])) || len(l.Attributes) < 4 {
					t.Error("missing request log correlation or attributes")
				}
			}
		}
	}
	if count != 2 {
		t.Errorf("got %d request logs", count)
	}
	totals := map[string]int64{}
	for _, rm := range metrics.ResourceMetrics {
		for _, sm := range rm.ScopeMetrics {
			for _, m := range sm.Metrics {
				var total int64
				for _, p := range m.GetSum().GetDataPoints() {
					total += p.GetAsInt()
				}
				for _, p := range m.GetHistogram().GetDataPoints() {
					total += int64(p.Count)
				}
				totals[m.Name] = total
			}
		}
	}
	if totals["atlas.http.requests"] != 2 || totals["atlas.http.errors"] != 1 || totals["http.server.request.duration"] != 2 {
		t.Fatalf("unexpected metrics %v", totals)
	}
}

func TestTelemetryDisabled(t *testing.T) {
	for _, endpoint := range []string{"", "http://localhost:4318"} {
		t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", endpoint)
		t.Setenv("OTEL_SDK_DISABLED", strconv.FormatBool(endpoint != ""))
		signals, err := newTelemetry(t.Context())
		if err != nil || signals != nil {
			t.Fatal("unexpected export")
		}
	}
}

func TestTelemetryDecisionCommit(t *testing.T) {
	api := isolatedDecisionAPI(t)
	if err := api.store.graph.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	recorder := tracetest.NewSpanRecorder()
	provider := sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(recorder))
	defer provider.Shutdown(t.Context())
	ctx := context.WithValue(t.Context(), telemetryKey{}, &telemetry{
		tracer: provider.Tracer(service), logger: slog.Default(),
	})
	seed := decisionSeed(sample(t))
	if err := api.store.appendDecision(ctx, 0, seed); err != nil {
		t.Fatal(err)
	}
	if err := api.store.appendDecision(ctx, 0, seed); err != stale {
		t.Fatalf("second append should be stale, got %v", err)
	}
	// The first append committed despite projection failure. The rejected
	// append must never attempt projection.
	type operation struct {
		name   string
		status codes.Code
	}
	var operations []operation
	for _, span := range recorder.Ended() {
		if span.Name() != "decision.lock.wait" {
			operations = append(operations, operation{span.Name(), span.Status().Code})
		}
	}
	want := []operation{
		{"decision.journal.append", codes.Unset},
		{"decision.projection.check", codes.Error},
		{"decision.journal.append", codes.Error},
	}
	if !slices.Equal(operations, want) {
		t.Fatalf("commit and stale retry produced %v, want %v", operations, want)
	}
}

func TestTelemetryCollectorOutage(t *testing.T) {
	server := isolatedDecisionAPI(t)
	// The temporary journal advances past the seed. Keep that projection
	// out of the graph used later by the disposable API.
	if err := server.store.graph.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	receiver := httptest.NewServer(http.NotFoundHandler())
	endpoint := receiver.URL
	receiver.Close()
	signals := testTelemetry(t, endpoint)
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if signals.shutdown(ctx) == nil {
			t.Error("expected failed export to closed collector")
		}
	}()
	api := signals.wrap(server.routes())
	history, err := server.store.decisionHistory(t.Context(), fullJournal)
	if err != nil {
		t.Fatal(err)
	}
	seq := len(history)
	body := raw(doc{"sequence": seq, "baseline": seq, "contract": decisionExample("orders-reporting-isolation")})
	w := httptest.NewRecorder()
	api.ServeHTTP(w, httptest.NewRequest("POST", "/api/decisions/save", bytes.NewReader(body)))
	if w.Code != 200 {
		t.Fatalf("save status %d", w.Code)
	}
	after, err := server.store.readDecisionJournal(t.Context(), fullJournal)
	if err != nil || len(after) != seq+1 {
		t.Fatalf("commit unavailable: %v", err)
	}
	w = httptest.NewRecorder()
	api.ServeHTTP(w, httptest.NewRequest("GET", "/api/explorer", nil))
	if w.Code != 200 {
		t.Fatalf("Explorer status %d", w.Code)
	}
}
