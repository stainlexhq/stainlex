package debugmiddleware

import (
	"bytes"
	"io"
	"log"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// captureLog sends the standard logger to a buffer for one test.
func captureLog(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buffer bytes.Buffer
	previous := log.Writer()
	log.SetOutput(&buffer)
	t.Cleanup(func() { log.SetOutput(previous) })
	return &buffer
}

// newRequest builds an outgoing request.
func newRequest(t *testing.T, method string, url string, body io.Reader) *http.Request {
	t.Helper()
	req, err := http.NewRequest(method, url, body)
	require.NoError(t, err)
	return req
}

// respondWith answers every request with one status, header set and body.
func respondWith(header http.Header, body io.Reader) MiddlewareNext {
	return func(req *http.Request) (*http.Response, error) {
		return &http.Response{
			StatusCode: http.StatusOK, ProtoMajor: 1, ProtoMinor: 1,
			Header: header, Body: io.NopCloser(body), Request: req,
		}, nil
	}
}

func TestLogsTheRequestAndTheResponse(t *testing.T) {
	logged := captureLog(t)
	req := newRequest(t, http.MethodPost, "https://example.com/items?limit=5", strings.NewReader(`{"a":1}`))
	req.Header.Set("User-Agent", "acme-cli")

	var sentBody []byte
	resp, err := NewRequestLogger(Credentials{}).Middleware()(req, func(req *http.Request) (*http.Response, error) {
		var err error
		sentBody, err = io.ReadAll(req.Body)
		require.NoError(t, err)
		return respondWith(http.Header{"X-Request-Id": {"r-1"}}, strings.NewReader(`{"ok":true}`))(req)
	})
	require.NoError(t, err)

	for _, want := range []string{
		"POST", "/items?limit=5", "example.com", "User-Agent: acme-cli", `{"a":1}`,
		"200", "X-Request-Id: r-1", `{"ok":true}`,
	} {
		assert.Contains(t, logged.String(), want)
	}
	assert.Equal(t, `{"a":1}`, string(sentBody), "the API still receives the body")
	received, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	assert.Equal(t, `{"ok":true}`, string(received), "the caller still receives the body")
}

func TestRedactsTheWellKnownCredentialHeaders(t *testing.T) {
	logged := captureLog(t)
	req := newRequest(t, http.MethodGet, "https://example.com/items", nil)
	req.Header.Add("Authorization", "Bearer secret-1")
	req.Header.Add("Authorization", "secret-2")
	for _, name := range []string{"Proxy-Authorization", "Api-Key", "X-Api-Key", "Cookie"} {
		req.Header.Set(name, "secret-"+name)
	}
	original := req.Header.Clone()

	var sent http.Header
	resp, err := NewRequestLogger(Credentials{}).Middleware()(req, func(req *http.Request) (*http.Response, error) {
		sent = req.Header.Clone()
		return respondWith(http.Header{"Set-Cookie": {"session=secret-3"}}, strings.NewReader("{}"))(req)
	})
	require.NoError(t, err)

	assert.NotContains(t, logged.String(), "secret-")
	assert.Contains(t, logged.String(), "Authorization: Bearer <REDACTED>", "the scheme stays readable")
	for _, name := range []string{"Proxy-Authorization", "Api-Key", "X-Api-Key", "Cookie", "Set-Cookie"} {
		assert.Contains(t, logged.String(), name+": <REDACTED>")
	}
	assert.Equal(t, original, sent, "the API still receives the credentials")
	assert.Equal(t, "session=secret-3", resp.Header.Get("Set-Cookie"), "the caller still receives the cookie")
}

func TestRedactsTheAPIsOwnCredentialHeader(t *testing.T) {
	logged := captureLog(t)
	req := newRequest(t, http.MethodGet, "https://example.com/items", nil)
	req.Header.Set("X-Acme-Token", "secret-token")

	logger := NewRequestLogger(Credentials{Headers: []string{"x-acme-token"}})
	_, err := logger.Middleware()(req, func(req *http.Request) (*http.Response, error) {
		assert.Equal(t, "secret-token", req.Header.Get("X-Acme-Token"))
		return respondWith(http.Header{"X-Acme-Token": {"secret-next"}}, strings.NewReader("{}"))(req)
	})
	require.NoError(t, err)
	assert.NotContains(t, logged.String(), "secret-")
	assert.Contains(t, logged.String(), "X-Acme-Token: <REDACTED>")
}

func TestRedactsTheAPIsOwnQueryCredential(t *testing.T) {
	logged := captureLog(t)
	const url = "https://example.com/items?limit=5&api_key=secret-1&api_key=secret-2&q=a%20b"
	req := newRequest(t, http.MethodGet, url, nil)

	logger := NewRequestLogger(Credentials{QueryParams: []string{"api_key"}})
	_, err := logger.Middleware()(req, func(req *http.Request) (*http.Response, error) {
		assert.Equal(t, url, req.URL.String(), "the API still receives the key")
		return respondWith(http.Header{}, strings.NewReader("{}"))(req)
	})
	require.NoError(t, err)
	assert.NotContains(t, logged.String(), "secret-")
	assert.Contains(t, logged.String(), "api_key=")
	assert.Contains(t, logged.String(), "limit=5")
}

func TestPassesOnATransportError(t *testing.T) {
	logged := captureLog(t)
	req := newRequest(t, http.MethodGet, "https://example.com/items", nil)
	_, err := NewRequestLogger(Credentials{}).Middleware()(req, func(*http.Request) (*http.Response, error) {
		return nil, assert.AnError
	})
	assert.ErrorIs(t, err, assert.AnError)
	assert.Contains(t, logged.String(), "/items")
}

// unreadable fails the test when it is read.
type unreadable struct{ t *testing.T }

func (u unreadable) Read([]byte) (int, error) {
	u.t.Error("the event stream was read before the caller asked for it")
	return 0, io.EOF
}

func TestDoesNotHoldBackAnEventStream(t *testing.T) {
	logged := captureLog(t)
	req := newRequest(t, http.MethodGet, "https://example.com/events", nil)
	stream := http.Header{"Content-Type": {"text/event-stream; charset=utf-8"}}
	resp, err := NewRequestLogger(Credentials{}).Middleware()(req, respondWith(stream, unreadable{t}))
	require.NoError(t, err)
	assert.NotNil(t, resp.Body)
	assert.Contains(t, logged.String(), "text/event-stream")
}

// brokenBody fails after its first bytes, and records that it was closed.
type brokenBody struct {
	content io.Reader
	closed  bool
}

func (b *brokenBody) Read(buffer []byte) (int, error) {
	read, err := b.content.Read(buffer)
	if err == io.EOF {
		err = assert.AnError
	}
	return read, err
}

func (b *brokenBody) Close() error {
	b.closed = true
	return nil
}

func TestAnUnreadableRequestBodyIsAnError(t *testing.T) {
	captureLog(t)
	body := &brokenBody{content: strings.NewReader("part")}
	req := newRequest(t, http.MethodPost, "https://example.com/items", body)
	_, err := NewRequestLogger(Credentials{}).Middleware()(req, func(*http.Request) (*http.Response, error) {
		t.Error("the request was sent")
		return nil, nil
	})
	assert.ErrorIs(t, err, assert.AnError)
	assert.True(t, body.closed)
}

func TestABrokenResponseBodyReachesTheCallerAsItArrived(t *testing.T) {
	logged := captureLog(t)
	req := newRequest(t, http.MethodGet, "https://example.com/items", nil)
	body := &brokenBody{content: strings.NewReader("part")}
	resp, err := NewRequestLogger(Credentials{}).Middleware()(req, func(req *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: http.StatusOK, Body: body, Request: req}, nil
	})
	require.NoError(t, err)

	received, err := io.ReadAll(resp.Body)
	assert.ErrorIs(t, err, assert.AnError)
	assert.Equal(t, "part", string(received))
	assert.Contains(t, logged.String(), "part")
	require.NoError(t, resp.Body.Close())
	assert.True(t, body.closed)
}

func TestRedactsACredentialHoweverItIsWritten(t *testing.T) {
	logged := captureLog(t)
	req := newRequest(t, http.MethodGet, "https://user:secret-0@example.com/items?api%5Fkey=secret-1&token%5B%5D=secret-2", nil)
	req.Header = http.Header{
		"authorization": {"secret-3 secret-4"},
		"Cookie":        {"a=secret-5; b=secret-6"},
		"x-acme-token":  {"Bearer secret-7"},
	}
	logger := NewRequestLogger(Credentials{Headers: []string{"X-ACME-Token"}, QueryParams: []string{"api_key", "token[]"}})
	_, err := logger.Middleware()(req, respondWith(http.Header{}, strings.NewReader("{}")))
	require.NoError(t, err)
	assert.NotContains(t, logged.String(), "secret-")
	assert.Contains(t, logged.String(), "/items?api%5Fkey=<REDACTED>&token%5B%5D=<REDACTED>")
}
