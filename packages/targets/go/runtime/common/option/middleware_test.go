package option

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestLogRequestHidesSensitiveHeadersAndKeepsTheRequest(t *testing.T) {
	var output bytes.Buffer
	req, err := http.NewRequest(http.MethodPost, "http://example.invalid/x", strings.NewReader(`{"a":1}`))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer secret")
	req.Header.Add("Cookie", "one")
	req.Header.Add("Cookie", "two")
	req.Header.Set("X-Visible", "shown")

	logRequest(log.New(&output, "", 0), req)

	logged := output.String()
	if strings.Contains(logged, "secret") || strings.Contains(logged, "one") || strings.Count(logged, "Cookie: ***") != 2 {
		t.Fatalf("log = %q, want sensitive values hidden, one *** per value", logged)
	}
	if !strings.Contains(logged, "X-Visible: shown") || !strings.Contains(logged, `{"a":1}`) {
		t.Fatalf("log = %q, want other headers and the body", logged)
	}
	if req.Header.Get("Authorization") != "Bearer secret" {
		t.Fatal("the request's own Authorization header changed")
	}
	if body, _ := io.ReadAll(req.Body); string(body) != `{"a":1}` {
		t.Fatalf("request body after logging = %q, want it unread", body)
	}
}

func TestLogResponseHidesSetCookieAndKeepsTheBody(t *testing.T) {
	var output bytes.Buffer
	res := &http.Response{
		StatusCode: http.StatusOK,
		ProtoMajor: 1,
		ProtoMinor: 1,
		Header:     http.Header{"Set-Cookie": []string{"session=secret"}},
		Body:       io.NopCloser(strings.NewReader("ok")),
	}

	logResponse(log.New(&output, "", 0), res)

	if logged := output.String(); strings.Contains(logged, "secret") || !strings.Contains(logged, "Set-Cookie: ***") {
		t.Fatalf("log = %q, want Set-Cookie hidden", logged)
	}
	if res.Header.Get("Set-Cookie") != "session=secret" {
		t.Fatal("the response's own Set-Cookie header changed")
	}
	if body, _ := io.ReadAll(res.Body); string(body) != "ok" {
		t.Fatalf("response body after logging = %q, want it unread", body)
	}
}

// secretBodies hold one secret each, in every form a body can carry it.
var secretBodies = map[string]string{
	"a JSON field":           `{"visible":1,"%s":"s3cret"}`,
	"a spaced JSON field":    `{ "%s" : "s3\"cret" , "visible": 1 }`,
	"a nested JSON field":    `{"visible":1,"items":[{"%s":"s3cret"}]}`,
	"a JSON list":            `{"visible":1,"%s":["s3cret","s3cret"]}`,
	"a JSON text in a text":  `{"visible":1,"raw":"{\"%s\":\"s3cret\"}"}`,
	"a line of an event":     "event: visible\ndata: {\"%s\":\"s3cret\"}\n\n",
	"JSON cut short":         `{"visible":1,"%s":"s3cre`,
	"a form field":           `visible=1&%s=s3cret`,
	"the first form field":   `%s=s3cret&visible=1`,
	"a nested form field":    `visible=1&auth%%5B%s%%5D=s3cret&auth[%s]=s3cret&auth.%s=s3cret`,
	"an address in a JSON":   `{"visible":"https://a.invalid/x?%s=s3cret\u0026%s=s3cret"}`,
	"a part of a multipart":  "--b\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\ns3\r\ncret\r\n--b\r\nContent-Disposition: form-data; name=\"visible\"\r\n\r\n1\r\n--b--\r\n",
	"a typed multipart part": "--b\r\nContent-Disposition: form-data; name=\"auth[%s]\"\r\nContent-Type: text/plain\r\n\r\ns3cret\r\n--b\r\nvisible\r\n--b--\r\n",
}

func TestNoLogHoldsASecretOfABody(t *testing.T) {
	for _, name := range []string{"access_token", "refresh_token", "client_secret", "authorization", "Client_Secret"} {
		for form, template := range secretBodies {
			body := strings.ReplaceAll(strings.ReplaceAll(template, "%s", name), "%%", "%")
			var output bytes.Buffer
			logger := log.New(&output, "", 0)
			req, err := http.NewRequest(http.MethodPost, "http://example.invalid/x", strings.NewReader(body))
			if err != nil {
				t.Fatal(err)
			}
			res := &http.Response{StatusCode: http.StatusOK, ProtoMajor: 1, ProtoMinor: 1, Body: io.NopCloser(strings.NewReader(body))}

			logRequest(logger, req)
			logResponse(logger, res)

			logged := output.String()
			if strings.Contains(logged, "s3") || strings.Contains(logged, "\"cret") || strings.Contains(logged, "\ncret") || strings.Contains(logged, "53") {
				t.Errorf("%s in %s: log = %q, want no secret", name, form, logged)
			}
			if strings.Count(logged, "visible") != 2 || strings.Count(logged, "***") < 2 {
				t.Errorf("%s in %s: log = %q, want the rest of the body", name, form, logged)
			}
			sent, _ := io.ReadAll(req.Body)
			received, _ := io.ReadAll(res.Body)
			if string(sent) != body || string(received) != body {
				t.Errorf("%s in %s: a body changed", name, form)
			}
		}
	}
}

func TestNoLogHoldsASecretOfAHeaderOrAnAddress(t *testing.T) {
	var output bytes.Buffer
	req, err := http.NewRequest(http.MethodGet, "http://example.invalid/x?access_token=s3cret&visible=1&client%5Fsecret=s3cret", nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Authorization", "Proxy-Authorization", "Access-Token", "X-Acme-Refresh-Token", "X-Client-Secret", "Client_secret"} {
		req.Header[name] = []string{"s3cret"}
	}
	res := &http.Response{
		StatusCode: http.StatusFound, ProtoMajor: 1, ProtoMinor: 1, Body: http.NoBody,
		Header: http.Header{"Location": []string{"https://a.invalid/#access_token=s3cret&visible=1"}, "Authorization": []string{"s3cret"}},
	}

	logRequest(log.New(&output, "", 0), req)
	logResponse(log.New(&output, "", 0), res)

	if logged := output.String(); strings.Contains(logged, "s3cret") || strings.Count(logged, "visible=1") != 2 {
		t.Fatalf("log = %q, want no secret and the rest of each address", logged)
	}
	if got := req.URL.Query(); got.Get("access_token") != "s3cret" {
		t.Fatalf("the request's own address changed: %v", got)
	}
}

func TestTheLogHidesTheAPIsOwnCredentials(t *testing.T) {
	headers, queries := sensitiveLogHeaders, sensitiveLogQueries
	defer func() { sensitiveLogHeaders, sensitiveLogQueries = headers, queries }()
	sensitiveLogHeaders = append(sensitiveLogHeaders, "X-Acme-Key")
	sensitiveLogQueries = []string{"acme key"}
	req := &http.Request{
		Method: http.MethodGet, Host: "example.invalid", Header: http.Header{"X-Acme-Key": []string{"s3cret"}},
		URL: &url.URL{Scheme: "http", Host: "example.invalid", Path: "/x", RawQuery: "acme+key=s3cret&visible=1&acme%20key=s3cret"},
	}
	var output bytes.Buffer

	logRequest(log.New(&output, "", 0), req)

	if logged := output.String(); strings.Contains(logged, "s3cret") || !strings.Contains(logged, "visible=1") {
		t.Fatalf("log = %q, want no secret and the rest of the address", logged)
	}
	if req.URL.RawQuery != "acme+key=s3cret&visible=1&acme%20key=s3cret" {
		t.Fatal("the request's own address changed")
	}
}

func TestALongSecretIsHiddenWhole(t *testing.T) {
	var output bytes.Buffer
	secret := strings.Repeat("s3cret", 50_000)
	res := &http.Response{
		StatusCode: http.StatusOK, ProtoMajor: 1, ProtoMinor: 1, ContentLength: -1, TransferEncoding: []string{"chunked"},
		Body: io.NopCloser(strings.NewReader("access_token=" + secret + "&visible=1")),
	}

	logResponse(log.New(&output, "", 0), res)

	if logged := output.String(); strings.Contains(logged, "s3cret") || !strings.Contains(logged, "access_token=***&visible=1") {
		t.Fatalf("the log of a long body holds a part of its secret: %.200q", logged)
	}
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
	queries := sensitiveLogQueries
	defer func() { sensitiveLogQueries = queries }()
	cases := readSecretCases(t)
	sensitiveLogQueries = []string{cases.OwnQueryName}

	for _, test := range append(cases.Texts, cases.Addresses...) {
		want := test.Logged
		if test.LoggedAsHTTP != "" {
			want = test.LoggedAsHTTP
		}
		var output bytes.Buffer
		res := &http.Response{
			StatusCode: http.StatusOK, ProtoMajor: 1, ProtoMinor: 1, ContentLength: int64(len(test.Text)),
			Header: http.Header{"X-Echo": []string{test.Text}}, Body: io.NopCloser(strings.NewReader(test.Text)),
		}

		logResponse(log.New(&output, "", 0), res)

		header, body, _ := strings.Cut(output.String(), "\r\n\r\n")
		if !strings.HasSuffix(header, "\r\nX-Echo: "+want) {
			t.Errorf("%s: header = %q, want %q", test.Text, header, want)
		}
		if body != want+"\n" {
			t.Errorf("%s: body = %q, want %q", test.Text, body, want)
		}
	}
}

func TestTheLogHidesTheHeadersThatEveryTargetHides(t *testing.T) {
	headers := sensitiveLogHeaders
	defer func() { sensitiveLogHeaders = headers }()
	cases := readSecretCases(t)
	sensitiveLogHeaders = append(slices.Clone(headers), cases.OwnHeaderName)
	header := http.Header{}
	for _, name := range cases.SecretHeaders {
		header[name] = []string{"s3cret"}
	}
	for _, name := range cases.ShownHeaders {
		header[name] = []string{"shown"}
	}
	var output bytes.Buffer

	logResponse(log.New(&output, "", 0), &http.Response{StatusCode: http.StatusOK, Header: header, Body: http.NoBody})

	logged := output.String()
	if strings.Contains(logged, "s3cret") || strings.Count(logged, ": ***") != len(cases.SecretHeaders) ||
		strings.Count(logged, ": shown") != len(cases.ShownHeaders) {
		t.Fatalf("log = %q, want the secret headers hidden, and no other", logged)
	}
}

func TestALongTextIsReadInLinearTime(t *testing.T) {
	cases := readSecretCases(t)
	for _, long := range cases.LongTexts {
		count := cases.LongLength / (len(long.Unit) + len(long.Closing))
		text := long.Prefix + strings.Repeat(long.Unit, count) + long.Suffix + strings.Repeat(long.Closing, count)
		start := time.Now()

		maskSecretFields(text)

		if took := time.Since(start); took > 5*time.Second {
			t.Errorf("%+v took %s", long, took)
		}
	}
}
