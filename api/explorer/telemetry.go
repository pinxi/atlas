package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/grafana/pyroscope-go"
	"go.opentelemetry.io/contrib/bridges/otelslog"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/exporters/otlp/otlplog/otlploghttp"
	"go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetrichttp"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/propagation"
	sdklog "go.opentelemetry.io/otel/sdk/log"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/trace"
)

const service = "atlas-api"

var buildCommit = "unknown"
var workPin = regexp.MustCompile(`^T-[1-9][0-9]{0,8}@[1-9][0-9]{0,8}$`)

func startProfiler() func() {
	endpoint := os.Getenv("ATLAS_PYROSCOPE")
	if endpoint == "" || strings.EqualFold(os.Getenv("OTEL_SDK_DISABLED"), "true") {
		return func() {}
	}
	p, err := pyroscope.Start(pyroscope.Config{
		ApplicationName: service, ServerAddress: endpoint,
		ProfileTypes: []pyroscope.ProfileType{pyroscope.ProfileCPU, pyroscope.ProfileInuseSpace},
	})
	if err != nil {
		slog.Warn("Profiling unavailable")
		return func() {}
	}
	return func() { _ = p.Stop() }
}

const exportTimeout = 2 * time.Second

type telemetry struct {
	tracer             trace.Tracer
	logger             *slog.Logger
	requests, failures metric.Int64Counter
	duration           metric.Float64Histogram
	shutdown           func(context.Context) error
}
type telemetryKey struct{}

// Older API builds ignore preview settings rather than sending unlabeled signals.
func previewResource() (*resource.Resource, error) {
	name := os.Getenv("ATLAS_PREVIEW")
	if name == "" {
		return resource.NewSchemaless(attribute.String("service.name", service)), nil
	}
	port, err := strconv.ParseUint(os.Getenv("ATLAS_PREVIEW_PORT"), 10, 16)
	api, web := os.Getenv("ATLAS_API_IMAGE"), os.Getenv("ATLAS_WEB_IMAGE")
	image := regexp.MustCompile("^[a-f0-9]{64}$")
	if err != nil || port == 0 || !regexp.MustCompile("^atlas-preview-[a-f0-9]{12}$").MatchString(name) || !image.MatchString(api) || !image.MatchString(web) {
		return nil, errors.New("invalid preview identity or collector port")
	}
	return resource.NewSchemaless(attribute.String("service.name", "atlas-preview-api"),
		attribute.String("service.instance.id", name), attribute.String("atlas.api_image", api),
		attribute.String("atlas.web_image", web)), os.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://host.docker.internal:"+strconv.Itoa(int(port)))
}

func newTelemetry(ctx context.Context) (*telemetry, error) {
	res, err := previewResource()
	if err != nil {
		return nil, err
	}
	endpoint := os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT")
	if endpoint == "" || strings.EqualFold(os.Getenv("OTEL_SDK_DISABLED"), "true") {
		return nil, nil
	}
	u, err := url.Parse(endpoint)
	if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("expected an HTTP(S) OTLP base URL without credentials, query or fragment")
	}
	te, err := otlptracehttp.New(ctx, otlptracehttp.WithTimeout(exportTimeout))
	if err != nil {
		return nil, err
	}
	me, err := otlpmetrichttp.New(ctx, otlpmetrichttp.WithTimeout(exportTimeout))
	if err != nil {
		te.Shutdown(ctx)
		return nil, err
	}
	le, err := otlploghttp.New(ctx, otlploghttp.WithTimeout(exportTimeout))
	if err != nil {
		te.Shutdown(ctx)
		me.Shutdown(ctx)
		return nil, err
	}
	tp := sdktrace.NewTracerProvider(sdktrace.WithResource(res), sdktrace.WithBatcher(te, sdktrace.WithMaxQueueSize(2048), sdktrace.WithExportTimeout(exportTimeout)))
	lp := sdklog.NewLoggerProvider(sdklog.WithResource(res), sdklog.WithProcessor(sdklog.NewBatchProcessor(le, sdklog.WithMaxQueueSize(2048), sdklog.WithExportTimeout(exportTimeout))))
	mp := sdkmetric.NewMeterProvider(sdkmetric.WithResource(res), sdkmetric.WithReader(sdkmetric.NewPeriodicReader(me, sdkmetric.WithTimeout(exportTimeout))))
	meter := mp.Meter(service)
	t := &telemetry{
		tracer: tp.Tracer(service),
		logger: otelslog.NewLogger(service, otelslog.WithLoggerProvider(lp)),
		shutdown: func(ctx context.Context) error {
			return errors.Join(tp.Shutdown(ctx), lp.Shutdown(ctx), mp.Shutdown(ctx))
		},
	}
	t.requests, err = meter.Int64Counter("atlas.http.requests")
	if err == nil {
		t.failures, err = meter.Int64Counter("atlas.http.errors")
	}
	if err == nil {
		t.duration, err = meter.Float64Histogram("http.server.request.duration", metric.WithUnit("s"), metric.WithExplicitBucketBoundaries(.005, .01, .025, .05, .075, .1, .25, .5, .75, 1, 2.5, 5, 10, 15))
	}
	if err != nil {
		t.shutdown(ctx)
		return nil, err
	}
	return t, nil
}

func telemetryLogger(ctx context.Context) *slog.Logger {
	if t, ok := ctx.Value(telemetryKey{}).(*telemetry); ok {
		return t.logger
	}
	return slog.Default()
}

// Phase names are constants. Database and driver errors can include user data.
func startPhase(ctx context.Context, name string) (context.Context, func(error)) {
	t, ok := ctx.Value(telemetryKey{}).(*telemetry)
	if !ok {
		return ctx, func(error) {}
	}
	ctx, span := t.tracer.Start(ctx, name)
	return ctx, func(err error) {
		if err != nil {
			span.SetStatus(codes.Error, "operation failed")
		}
		span.End()
	}
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }
func (w *statusWriter) WriteHeader(status int) {
	if w.status == 0 {
		w.status = status
	}
	w.ResponseWriter.WriteHeader(status)
}
func (w *statusWriter) Write(p []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	return w.ResponseWriter.Write(p)
}

func (t *telemetry) wrap(next http.Handler) http.Handler {
	if t == nil {
		return next
	}
	commit := buildCommit
	if !regexp.MustCompile("^[0-9a-f]{40}$").MatchString(commit) {
		commit = "unknown"
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		ctx := propagation.TraceContext{}.Extract(r.Context(), propagation.HeaderCarrier(r.Header))
		ctx, span := t.tracer.Start(context.WithValue(ctx, telemetryKey{}, t), "HTTP", trace.WithSpanKind(trace.SpanKindServer))
		defer span.End()
		req := r.WithContext(ctx)
		out := &statusWriter{ResponseWriter: w}
		completed := false
		defer func() {
			elapsed := time.Since(start).Seconds()
			status := out.status
			if !completed {
				status = 500
			} else if status == 0 {
				status = 200
			}
			method := req.Method
			switch method {
			case "GET", "POST", "HEAD", "PUT", "PATCH", "DELETE", "OPTIONS", "CONNECT", "TRACE":
			default:
				method = "_OTHER"
			}
			// ServeMux sets Pattern during dispatch. Never use URL.Path as a fallback.
			route := req.Pattern
			if _, path, ok := strings.Cut(route, " "); ok {
				route = path
			}
			if route == "" {
				route = "unmatched"
			}
			attrs := []attribute.KeyValue{attribute.String("http.request.method", method), attribute.String("http.route", route), attribute.Int("http.response.status_code", status)}
			span.SetName(method + " " + route)
			span.SetAttributes(attrs...)
			span.SetAttributes(attribute.String("atlas.commit", commit))
			logger := t.logger
			if pin := req.Header.Get("X-Atlas-Work"); workPin.MatchString(pin) {
				span.SetAttributes(attribute.String("atlas.work", pin))
				logger = logger.With("atlas.work", pin)
			}
			labels := metric.WithAttributes(attrs...)
			t.requests.Add(ctx, 1, labels)
			t.duration.Record(ctx, elapsed, labels)
			level := slog.LevelInfo
			if status >= 400 {
				level = slog.LevelWarn
				t.failures.Add(ctx, 1, labels)
			}
			if status >= 500 {
				level = slog.LevelError
				span.SetStatus(codes.Error, "server error")
			}
			logger.Log(ctx, level, "HTTP request", "atlas.commit", commit, "method", method, "route", route, "status", status, "duration_seconds", elapsed)
		}()
		next.ServeHTTP(out, req)
		completed = true
	})
}
