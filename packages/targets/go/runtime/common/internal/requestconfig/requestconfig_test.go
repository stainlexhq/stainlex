package requestconfig

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestRetryDelayUsesRetryAfterSecondsWithNoUpperBound(t *testing.T) {
	res := &http.Response{Header: http.Header{"Retry-After": []string{"61"}}}
	if delay := retryDelay(res, 0); delay != 61*time.Second {
		t.Fatalf("retryDelay = %s, want 61s", delay)
	}
}

func TestRetryDelayFloorsANegativeRetryAfterAtZero(t *testing.T) {
	res := &http.Response{Header: http.Header{"Retry-After": []string{"-5"}}}
	if delay := retryDelay(res, 0); delay != 0 {
		t.Fatalf("retryDelay = %s, want 0", delay)
	}
}

func TestRetryDelayPrefersRetryAfterMs(t *testing.T) {
	res := &http.Response{Header: http.Header{"Retry-After-Ms": []string{"250"}, "Retry-After": []string{"9"}}}
	if delay := retryDelay(res, 0); delay != 250*time.Millisecond {
		t.Fatalf("retryDelay = %s, want 250ms", delay)
	}
}

func TestRetryDelayBacksOffWithJitterUpToEightSeconds(t *testing.T) {
	for retryCount, ceiling := range []time.Duration{500 * time.Millisecond, time.Second, 2 * time.Second, 4 * time.Second, 8 * time.Second, 8 * time.Second} {
		delay := retryDelay(nil, retryCount)
		if delay > ceiling || delay <= ceiling*3/4 {
			t.Fatalf("retryDelay(nil, %d) = %s, want in (%s, %s]", retryCount, delay, ceiling*3/4, ceiling)
		}
	}
}

func TestShouldRetry(t *testing.T) {
	request, err := http.NewRequest(http.MethodGet, "http://example.invalid/", nil)
	if err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		status     int
		header     string
		wantsRetry bool
	}{
		{http.StatusRequestTimeout, "", true},
		{http.StatusConflict, "", true},
		{http.StatusTooManyRequests, "", true},
		{http.StatusInternalServerError, "", true},
		{http.StatusServiceUnavailable, "", true},
		{http.StatusBadRequest, "", false},
		{http.StatusNotFound, "", false},
		{http.StatusOK, "true", true},
		{http.StatusServiceUnavailable, "false", false},
	}
	for _, c := range cases {
		res := &http.Response{StatusCode: c.status, Header: http.Header{}}
		if c.header != "" {
			res.Header.Set("x-should-retry", c.header)
		}
		if got := shouldRetry(request, res); got != c.wantsRetry {
			t.Errorf("shouldRetry(%d, x-should-retry %q) = %t, want %t", c.status, c.header, got, c.wantsRetry)
		}
	}
	if !shouldRetry(request, nil) {
		t.Error("shouldRetry after a transport error = false, want true")
	}
}

func TestExecuteMakesThreeAttemptsOnTwoRetries(t *testing.T) {
	attempts := 0
	var retryCounts []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempts++
		retryCounts = append(retryCounts, r.Header.Get("X-Stainless-Retry-Count"))
		w.Header().Set("Retry-After-Ms", "0")
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer server.Close()

	cfg, err := NewRequestConfig(context.Background(), http.MethodGet, "retry", nil, nil, WithDefaultBaseURL(server.URL+"/"))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.MaxRetries != 2 {
		t.Fatalf("MaxRetries = %d, want 2", cfg.MaxRetries)
	}
	if err := cfg.Execute(); err == nil {
		t.Fatal("Execute = nil, want the 503 as an error")
	}
	if attempts != 3 {
		t.Fatalf("attempts = %d, want 3", attempts)
	}
	if got := retryCounts[0] + retryCounts[1] + retryCounts[2]; got != "012" {
		t.Fatalf("retry count headers = %q, want 0, 1, 2", retryCounts)
	}
}

func TestNewRequestConfigSendsNoTimeoutHeaderWithoutATimeout(t *testing.T) {
	cfg, err := NewRequestConfig(context.Background(), http.MethodGet, "x", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.RequestTimeout != 0 {
		t.Fatalf("RequestTimeout = %s, want no default timeout", cfg.RequestTimeout)
	}
	if _, ok := cfg.Request.Header["X-Stainless-Timeout"]; ok {
		t.Fatal("X-Stainless-Timeout is set, want it deleted")
	}
}

func TestNormalizedOSComparesAgainstWindowSoWindowsIsOther(t *testing.T) {
	want := map[string]string{"linux": "Linux", "darwin": "MacOS", "windows": "Other:windows"}[runtime.GOOS]
	if got := getNormalizedOS(); want != "" && got != want {
		t.Fatalf("getNormalizedOS() = %q, want %q", got, want)
	}
}

func TestShouldRetryRefusesABodyThatCannotBeReadAgain(t *testing.T) {
	request := httptest.NewRequest(http.MethodPost, "http://example.invalid/", strings.NewReader("{}"))
	request.GetBody = nil
	if shouldRetry(request, nil) {
		t.Fatal("shouldRetry with a body that cannot be read again = true, want false")
	}
}

func TestRetryDelayReadsRetryAfterAsAnHTTPDate(t *testing.T) {
	date := time.Now().Add(30 * time.Second).UTC().Format(time.RFC1123)
	res := &http.Response{Header: http.Header{"Retry-After": []string{date}}}
	if delay := retryDelay(res, 0); delay <= 28*time.Second || delay > 30*time.Second {
		t.Fatalf("retryDelay = %s, want about 30s", delay)
	}
}

func TestExecuteSendsABodyThatCannotBeReadAgainOnce(t *testing.T) {
	attempts := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempts++
		w.Header().Set("Retry-After-Ms", "0")
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer server.Close()

	body := struct{ io.Reader }{strings.NewReader("{}")}
	cfg, err := NewRequestConfig(context.Background(), http.MethodPost, "once", body, nil, WithDefaultBaseURL(server.URL+"/"))
	if err != nil {
		t.Fatal(err)
	}
	if err := cfg.Execute(); err == nil {
		t.Fatal("Execute = nil, want the 503 as an error")
	}
	if attempts != 1 {
		t.Fatalf("attempts = %d, want 1", attempts)
	}
}

func TestCloneOfABodyThatCannotBeReadAgainReturnsErrBodyNotReplayable(t *testing.T) {
	attempts := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempts++
	}))
	defer server.Close()

	body := struct{ io.Reader }{strings.NewReader("{}")}
	cfg, err := NewRequestConfig(context.Background(), http.MethodPost, "once", body, nil, WithDefaultBaseURL(server.URL+"/"))
	if err != nil {
		t.Fatal(err)
	}
	cfg.attachBody()
	clone := cfg.Clone(context.Background())
	if clone == nil || clone.Request == nil {
		t.Fatal("Clone with a one-shot body = nil, want a configuration that reports the error")
	}
	_ = clone.Request.URL.Query()
	if err := clone.Apply(); !errors.Is(err, ErrBodyNotReplayable) {
		t.Fatalf("Apply = %v, want ErrBodyNotReplayable", err)
	}
	if err := clone.Execute(); !errors.Is(err, ErrBodyNotReplayable) {
		t.Fatalf("Execute = %v, want ErrBodyNotReplayable", err)
	}
	if attempts != 0 {
		t.Fatalf("attempts = %d, want none", attempts)
	}
}
