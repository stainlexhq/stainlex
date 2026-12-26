package debugmiddleware

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"runtime"
	"strings"
	"testing"
	"time"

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
	received, err := io.ReadAll(resp.Body)
	require.NoError(t, err)

	for _, want := range []string{
		"POST", "/items?limit=5", "example.com", "User-Agent: acme-cli", `{"a":1}`,
		"200", "X-Request-Id: r-1", `{"ok":true}`,
	} {
		assert.Contains(t, logged.String(), want)
	}
	assert.Equal(t, `{"a":1}`, string(sentBody), "the API still receives the body")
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

func TestABrokenRequestBodyReachesTheAPIAsItIs(t *testing.T) {
	logged := captureLog(t)
	body := &brokenBody{content: strings.NewReader("part")}
	req := newRequest(t, http.MethodPost, "https://example.com/items", body)
	_, err := NewRequestLogger(Credentials{}).Middleware()(req, func(req *http.Request) (*http.Response, error) {
		sent, err := io.ReadAll(req.Body)
		assert.Equal(t, "part", string(sent))
		require.NoError(t, req.Body.Close())
		return nil, err
	})
	assert.ErrorIs(t, err, assert.AnError)
	assert.True(t, body.closed)
	assert.Contains(t, logged.String(), "part")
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
	assert.Equal(t, 1, strings.Count(logged.String(), "part"), "the body is logged once")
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

// receive answers a plain request with a response body through the middleware.
func receive(t *testing.T, contentType string, body io.Reader) *http.Response {
	t.Helper()
	req := newRequest(t, http.MethodGet, "https://example.com/items", nil)
	header := http.Header{"Content-Type": {contentType}}
	resp, err := NewRequestLogger(Credentials{}).Middleware()(req, respondWith(header, body))
	require.NoError(t, err)
	return resp
}

func TestALongTextBodyIsCutInTheLogOnly(t *testing.T) {
	logged := captureLog(t)
	// A two-byte letter lies across the limit, so the cut must not split it.
	text := strings.Repeat("a", bodyLogLimit-1) + "\u00e9" + "tail"
	received, err := io.ReadAll(receive(t, "text/plain", strings.NewReader(text)).Body)
	require.NoError(t, err)

	assert.Equal(t, text, string(received))
	assert.NotContains(t, logged.String(), "tail")
	assert.Contains(t, logged.String(), "aaa\n[cut: this body is 65541 bytes long, and only its first 65535 are shown]")
}

func TestATextBodyOfExactlyTheLimitIsNotCut(t *testing.T) {
	logged := captureLog(t)
	text := strings.Repeat("a", bodyLogLimit)
	_, err := io.ReadAll(receive(t, "text/plain", strings.NewReader(text)).Body)
	require.NoError(t, err)
	assert.Contains(t, logged.String(), text)
	assert.NotContains(t, logged.String(), "[cut")
}

func TestBinaryContentIsLoggedByTypeAndSize(t *testing.T) {
	logged := captureLog(t)
	for _, content := range []string{"\x89PNG\r\n\x1a\n", "secret\x00bytes", "caf\xe9"} {
		_, err := io.ReadAll(receive(t, "image/png", strings.NewReader(content)).Body)
		require.NoError(t, err)
	}
	assert.Contains(t, logged.String(), "[binary content: image/png, 8 bytes]")
	assert.Contains(t, logged.String(), "[binary content: image/png, 12 bytes]")
	assert.Contains(t, logged.String(), "[binary content: image/png, 4 bytes]")
	assert.NotContains(t, logged.String(), "PNG")
	assert.NotContains(t, logged.String(), "secret")
}

func TestALargeUploadKeepsMemoryFlat(t *testing.T) {
	const size = 256 << 20
	logged := captureLog(t)
	upload := io.LimitReader(endlessText{}, size)
	req := newRequest(t, http.MethodPost, "https://example.com/files", upload)

	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	_, err := NewRequestLogger(Credentials{}).Middleware()(req, func(req *http.Request) (*http.Response, error) {
		sent, err := io.Copy(io.Discard, req.Body)
		assert.EqualValues(t, size, sent)
		assert.NoError(t, err)
		return respondWith(http.Header{}, strings.NewReader("{}"))(req)
	})
	runtime.ReadMemStats(&after)
	require.NoError(t, err)
	assert.Less(t, after.TotalAlloc-before.TotalAlloc, uint64(4<<20), "bytes allocated for a 256 MB upload")
	assert.Less(t, logged.Len(), 2*bodyLogLimit)
}

// endlessText reads as the letter x for ever.
type endlessText struct{}

func (endlessText) Read(buffer []byte) (int, error) {
	for index := range buffer {
		buffer[index] = 'x'
	}
	return len(buffer), nil
}

func TestAStreamArrivesLineByLine(t *testing.T) {
	for _, contentType := range []string{"application/x-ndjson", "text/event-stream", "application/json", ""} {
		captureLog(t)
		server, body := io.Pipe()
		arrived := make(chan string)
		go func() {
			defer close(arrived)
			lines := bufio.NewScanner(receive(t, contentType, server).Body)
			for lines.Scan() {
				arrived <- lines.Text()
			}
		}()
		for _, line := range []string{`{"n":1}`, `{"n":2}`} {
			go func() { _, _ = body.Write([]byte(line + "\n")) }()
			select {
			case got := <-arrived:
				assert.Equal(t, line, got, contentType)
			case <-time.After(5 * time.Second):
				t.Errorf("%q: %s was held back", contentType, line)
			}
		}
		require.NoError(t, body.Close())
		<-arrived
	}
}

func TestABodyClosedEarlyIsLoggedAsFarAsItWasRead(t *testing.T) {
	logged := captureLog(t)
	resp := receive(t, "application/x-ndjson", io.MultiReader(strings.NewReader("first\n"), unreadable{t}))
	_, err := io.ReadFull(resp.Body, make([]byte, 6))
	require.NoError(t, err)
	require.NoError(t, resp.Body.Close())
	assert.Contains(t, logged.String(), "Response body:\nfirst")
}

func TestAServerCannotControlTheTerminalThroughTheLog(t *testing.T) {
	logged := captureLog(t)
	req := newRequest(t, http.MethodGet, "https://example.com/items", nil)
	_, err := NewRequestLogger(Credentials{}).Middleware()(req, func(*http.Request) (*http.Response, error) {
		return &http.Response{
			StatusCode: http.StatusOK, Status: "200 \x1b[2JOK", Header: http.Header{"X-Name": {"a\x1b]0;x\x07b\x9bc"}},
			Body: io.NopCloser(strings.NewReader("")),
		}, nil
	})
	require.NoError(t, err)
	assert.Contains(t, logged.String(), "X-Name: a\ufffd]0;x\ufffdb\ufffdc")
	for _, control := range []string{"\x1b", "\x07", "\x9bc"} {
		assert.NotContains(t, logged.String(), control)
	}
}

func TestNoSecretFieldOfABodyIsLogged(t *testing.T) {
	// Each body carries one secret under the name that %s stands for, and one field that stays.
	bodies := map[string]string{
		"a JSON field":          `{"visible":1,"%s":"s3cret"}`,
		"a spaced JSON field":   `{ "%s" : "s3\"cret" , "visible": 1 }`,
		"a nested JSON field":   `{"visible":1,"items":[{"%s":"s3cret"}]}`,
		"a JSON list":           `{"visible":1,"%s":["s3cret","s3cret"]}`,
		"a JSON text in a text": `{"visible":1,"raw":"{\"%s\":\"s3cret\"}"}`,
		"a line of an event":    "event: visible\ndata: {\"%s\":\"s3cret\"}\n\n",
		"JSON cut short":        `{"visible":1,"%s":"s3cre`,
		"a form field":          `visible=1&%s=s3cret`,
		"a nested form field":   `visible=1&auth[%s]=s3cret&auth.%s=s3cret`,
		"an address in a JSON":  `{"visible":"https://a.invalid/x?%s=s3cret\u0026%s=s3cret"}`,
		"a part of a multipart": "--b\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\ns3\r\ncret\r\n--b\r\nvisible\r\n--b--\r\n",
	}
	for _, name := range []string{"access_token", "refresh_token", "client_secret", "authorization", "Client_Secret"} {
		for form, template := range bodies {
			t.Run(name+" in "+form, func(t *testing.T) {
				logged := captureLog(t)
				body := strings.ReplaceAll(template, "%s", name)
				req := newRequest(t, http.MethodPost, "https://example.com/token", strings.NewReader(body))
				var sent []byte
				resp, err := NewRequestLogger(Credentials{}).Middleware()(req, func(req *http.Request) (*http.Response, error) {
					var err error
					sent, err = io.ReadAll(req.Body)
					require.NoError(t, err)
					return respondWith(http.Header{}, strings.NewReader(body))(req)
				})
				require.NoError(t, err)
				received, err := io.ReadAll(resp.Body)
				require.NoError(t, err)

				assert.NotContains(t, logged.String(), "s3")
				assert.NotContains(t, logged.String(), `\"cret`, "a quote in a secret does not end it")
				assert.NotContains(t, logged.String(), "\ncret", "a line end in a secret does not end it")
				assert.Equal(t, 2, strings.Count(logged.String(), "visible"), logged.String())
				assert.GreaterOrEqual(t, strings.Count(logged.String(), redacted), 2)
				assert.Equal(t, body, string(sent))
				assert.Equal(t, body, string(received))
			})
		}
	}
}

func TestASecretThatALongBodyIsCutInIsNotLogged(t *testing.T) {
	logged := captureLog(t)
	req := newRequest(t, http.MethodGet, "https://example.com/token", nil)
	body := `{"visible":1,"access_token":"` + strings.Repeat("s3cret", bodyLogLimit) + `"}`
	resp, err := NewRequestLogger(Credentials{}).Middleware()(req, respondWith(http.Header{}, strings.NewReader(body)))
	require.NoError(t, err)
	_, err = io.ReadAll(resp.Body)
	require.NoError(t, err)

	assert.NotContains(t, logged.String(), "s3cret")
	assert.Contains(t, logged.String(), `{"visible":1,"access_token":"`+redacted)
	assert.Contains(t, logged.String(), "[cut: this body is ")
}

func TestNoSecretOfAHeaderOrAnAddressIsLogged(t *testing.T) {
	logged := captureLog(t)
	req := newRequest(t, http.MethodGet, "https://example.com/x?access_token=s3cret&visible=1&client%5Fsecret=s3cret", nil)
	for _, name := range []string{"Authorization", "Proxy-Authorization", "Access-Token", "X-Acme-Refresh-Token", "X-Client-Secret"} {
		req.Header.Set(name, "s3cret")
	}
	header := http.Header{"Location": {"https://a.invalid/#access_token=s3cret&visible=1"}, "Authorization": {"s3cret"}}
	_, err := NewRequestLogger(Credentials{}).Middleware()(req, respondWith(header, http.NoBody))
	require.NoError(t, err)

	assert.NotContains(t, logged.String(), "s3cret")
	assert.Equal(t, 2, strings.Count(logged.String(), "visible=1"), logged.String())
	assert.Equal(t, "s3cret", req.URL.Query().Get("access_token"), "the API still receives the address")
}

// secretCases are the names, addresses and texts that the four targets' logs are tested with, read from the
// file that the spec which runs these tests puts beside them.
type secretCases struct {
	OwnQueryName  string       `json:"ownQueryName"`
	SecretNames   []string     `json:"secretNames"`
	ShownNames    []string     `json:"shownNames"`
	SecretHeaders []string     `json:"secretHeaders"`
	ShownHeaders  []string     `json:"shownHeaders"`
	Addresses     []loggedText `json:"addresses"`
	Texts         []loggedText `json:"texts"`
	OwnHeaderName string       `json:"ownHeaderName"`
	LongTexts     []longText   `json:"longTexts"`
	LongLength    int          `json:"longTextLength"`
}

// longText is a text that is slow to read when a reader goes back over it: a unit written over and over, then as
// many closings, with two others around the units.
type longText struct {
	Prefix  string `json:"prefix"`
	Unit    string `json:"unit"`
	Suffix  string `json:"suffix"`
	Closing string `json:"closing"`
}

// loggedText is a text and what a log shows of it. A log of HTTP text can show less than one of parsed values.
type loggedText struct {
	Text         string `json:"text"`
	Logged       string `json:"logged"`
	LoggedAsHTTP string `json:"loggedAsHttp"`
}

// readSecretCases reads the cases, with every name in a JSON text, a form and an address among the texts.
func readSecretCases(t *testing.T) secretCases {
	t.Helper()
	content, err := os.ReadFile("testdata/log-secrets.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases secretCases
	if err := json.Unmarshal(content, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases.SecretNames) == 0 || len(cases.ShownNames) == 0 || len(cases.Addresses) == 0 || len(cases.Texts) == 0 || len(cases.LongTexts) == 0 {
		t.Fatal("the case list is empty")
	}
	for _, template := range []string{`{"%s":"VALUE","n":"KEEP"}`, "n=KEEP&%s=VALUE", "https://a.invalid/p?%s=VALUE&n=KEEP"} {
		for _, name := range cases.SecretNames {
			text := strings.ReplaceAll(template, "%s", name)
			cases.Texts = append(cases.Texts, loggedText{Text: strings.ReplaceAll(text, "VALUE", "s3cret"), Logged: strings.ReplaceAll(text, "VALUE", "***")})
		}
		for _, name := range cases.ShownNames {
			text := strings.ReplaceAll(template, "%s", name)
			cases.Texts = append(cases.Texts, loggedText{Text: text, Logged: text})
		}
	}
	return cases
}

func TestTheLogShowsWhatEveryTargetShows(t *testing.T) {
	cases := readSecretCases(t)
	for _, test := range append(cases.Texts, cases.Addresses...) {
		want := test.Logged
		if test.LoggedAsHTTP != "" {
			want = test.LoggedAsHTTP
		}
		want = strings.ReplaceAll(want, "***", redacted)
		logged := captureLog(t)
		req := newRequest(t, http.MethodGet, "https://example.com/items", nil)
		header := http.Header{"X-Echo": {test.Text}}

		logger := NewRequestLogger(Credentials{QueryParams: []string{cases.OwnQueryName}})
		resp, err := logger.Middleware()(req, respondWith(header, strings.NewReader(test.Text)))
		require.NoError(t, err)
		_, err = io.ReadAll(resp.Body)
		require.NoError(t, err)

		assert.Contains(t, logged.String(), "\r\nX-Echo: "+want+"\r\n", test.Text)
		assert.True(t, strings.HasSuffix(logged.String(), "Response body:\n"+want+"\n"), "%s: %s", test.Text, logged)
	}
}

func TestTheLogHidesTheHeadersThatEveryTargetHides(t *testing.T) {
	cases := readSecretCases(t)
	logged := captureLog(t)
	header := http.Header{}
	for _, name := range cases.SecretHeaders {
		header[name] = []string{"s3cret"}
	}
	for _, name := range cases.ShownHeaders {
		header[name] = []string{"shown"}
	}
	req := newRequest(t, http.MethodGet, "https://example.com/items", nil)
	logger := NewRequestLogger(Credentials{Headers: []string{cases.OwnHeaderName}})
	_, err := logger.Middleware()(req, respondWith(header, http.NoBody))
	require.NoError(t, err)

	assert.NotContains(t, logged.String(), "s3cret")
	assert.Equal(t, len(cases.SecretHeaders), strings.Count(logged.String(), ": "+redacted), logged.String())
	assert.Equal(t, len(cases.ShownHeaders), strings.Count(logged.String(), ": shown"), logged.String())
}

func TestALongTextIsReadInLinearTime(t *testing.T) {
	cases := readSecretCases(t)
	for _, long := range cases.LongTexts {
		count := cases.LongLength / (len(long.Unit) + len(long.Closing))
		text := long.Prefix + strings.Repeat(long.Unit, count) + long.Suffix + strings.Repeat(long.Closing, count)
		start := time.Now()

		NewRequestLogger(Credentials{}).redactSecretFields(text)

		assert.Less(t, time.Since(start), 5*time.Second, "%+v", long)
	}
}
