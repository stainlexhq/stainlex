package option

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"stainlex.invalid/runtime/internal/requestconfig"
)

// recordedRequest is what the test server saw of one request.
type recordedRequest struct {
	body          string
	contentLength string
}

// newRecordingServer answers each request with the next of statuses, then
// 200, and records every request's body and Content-Length.
func newRecordingServer(t *testing.T, statuses ...int) (*httptest.Server, *[]recordedRequest) {
	t.Helper()
	recorded := []recordedRequest{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		content, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
		}
		recorded = append(recorded, recordedRequest{body: string(content), contentLength: strconv.FormatInt(r.ContentLength, 10)})
		status := http.StatusOK
		if len(statuses) > 0 {
			status, statuses = statuses[0], statuses[1:]
		}
		w.Header().Set("Retry-After-Ms", "0")
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = w.Write([]byte("{}"))
	}))
	t.Cleanup(server.Close)
	return server, &recorded
}

// executePage applies opts to cfg and sends it.
func executePage(t *testing.T, cfg *requestconfig.RequestConfig, opts ...RequestOption) {
	t.Helper()
	if err := cfg.Apply(opts...); err != nil {
		t.Fatal(err)
	}
	if err := cfg.Execute(); err != nil {
		t.Fatal(err)
	}
}

// newSearchConfig builds a POST whose JSON body is body, as a paged method's
// first request.
func newSearchConfig(t *testing.T, server *httptest.Server, body string, opts ...RequestOption) *requestconfig.RequestConfig {
	t.Helper()
	var dst map[string]any
	opts = append([]RequestOption{requestconfig.WithDefaultBaseURL(server.URL + "/")}, opts...)
	cfg, err := requestconfig.NewRequestConfig(context.Background(), http.MethodPost, "search", []byte(body), &dst, opts...)
	if err != nil {
		t.Fatal(err)
	}
	return cfg
}

// requireBodies fails unless the server saw exactly these bodies, each with
// its own length.
func requireBodies(t *testing.T, recorded []recordedRequest, want ...string) {
	t.Helper()
	if len(recorded) != len(want) {
		t.Fatalf("requests = %d %v, want %d", len(recorded), recorded, len(want))
	}
	for i, body := range want {
		if recorded[i].body != body || recorded[i].contentLength != strconv.Itoa(len(body)) {
			t.Errorf("request %d = %q (Content-Length %s), want %q (%d)", i, recorded[i].body, recorded[i].contentLength, body, len(body))
		}
	}
}

func TestWithJSONSetOnACloneSendsTheCursorOnEveryLaterPage(t *testing.T) {
	server, recorded := newRecordingServer(t)
	first := newSearchConfig(t, server, `{"status":"paid"}`)
	executePage(t, first)
	second := first.Clone(context.Background())
	executePage(t, second, WithJSONSet("cursor", "c2"))
	third := second.Clone(context.Background())
	executePage(t, third, WithJSONSet("cursor", "c3"))

	requireBodies(t, *recorded, `{"status":"paid"}`, `{"status":"paid","cursor":"c2"}`, `{"status":"paid","cursor":"c3"}`)
}

func TestARetryResendsTheWholeEditedBody(t *testing.T) {
	server, recorded := newRecordingServer(t, http.StatusServiceUnavailable, http.StatusOK, http.StatusServiceUnavailable)
	first := newSearchConfig(t, server, `{"status":"paid"}`)
	executePage(t, first)
	second := first.Clone(context.Background())
	executePage(t, second, WithJSONSet("cursor", "c2"))

	requireBodies(t, *recorded, `{"status":"paid"}`, `{"status":"paid"}`, `{"status":"paid","cursor":"c2"}`, `{"status":"paid","cursor":"c2"}`)
}

func TestWithJSONDelOnACloneSendsTheEditedBody(t *testing.T) {
	server, recorded := newRecordingServer(t)
	first := newSearchConfig(t, server, `{"status":"paid","cursor":"c1"}`)
	executePage(t, first)
	executePage(t, first.Clone(context.Background()), WithJSONDel("cursor"))

	requireBodies(t, *recorded, `{"status":"paid","cursor":"c1"}`, `{"status":"paid"}`)
}

func TestARequestWithNoBodyEditSendsItsBodyUnchanged(t *testing.T) {
	server, recorded := newRecordingServer(t)
	first := newSearchConfig(t, server, `{"status":"paid"}`)
	executePage(t, first)
	executePage(t, first.Clone(context.Background()))
	executePage(t, newSearchConfig(t, server, `{"status":"paid"}`, WithJSONSet("limit", 2)))

	requireBodies(t, *recorded, `{"status":"paid"}`, `{"status":"paid"}`, `{"status":"paid","limit":2}`)
}
