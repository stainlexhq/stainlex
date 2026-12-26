// Package debugmiddleware logs each request and response of a generated CLI run with `--debug`,
// with credentials redacted.
package debugmiddleware

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"
)

type (
	// Middleware has the shape of the Go SDK's option.Middleware, declared here so that this package
	// needs no SDK.
	Middleware = func(*http.Request, MiddlewareNext) (*http.Response, error)
	// MiddlewareNext has the shape of the Go SDK's option.MiddlewareNext.
	MiddlewareNext = func(*http.Request) (*http.Response, error)
)

// Credentials names where an API carries its credentials, beyond the headers that are always
// redacted.
type Credentials struct {
	Headers     []string // header names, in any case
	QueryParams []string // query parameter names, exactly as sent
}

// RequestLogger logs requests and responses to the standard logger.
type RequestLogger struct {
	credentials Credentials
}

// NewRequestLogger returns a logger that redacts the API's own credentials too.
func NewRequestLogger(credentials Credentials) *RequestLogger {
	return &RequestLogger{credentials: credentials}
}

// redacted stands in the log for a credential.
const redacted = "<REDACTED>"

// nameEnd ends the name of a field, after its nesting in the names of a form.
const nameEnd = `\]*(?:\[[0-9]*\])*$`

var (
	// secretName matches the name of a field that holds a secret in any API, such
	// as access_token, oauthAccessToken or auth[client-secret], by its end.
	secretName = regexp.MustCompile(`(?i)(?:access[_-]?token|client[_-]?secret|refresh[_-]?token)` + nameEnd)
	// authorizationName matches a name that ends in authorization, after a separator or a change of case.
	authorizationName = regexp.MustCompile(`(?:(?i:(?:^|[^a-z0-9])authorization)|Authorization|[a-z0-9]AUTHORIZATION)` + nameEnd)
	// secretHeader matches a header named after such a field, such as X-Acme-Access-Token.
	secretHeader = regexp.MustCompile(`(?i)(?:access|refresh)[_-]?token|client[_-]?secret|authorization$`)
	// userInfo matches the user part of an address, which can hold a password.
	userInfo = regexp.MustCompile(`://[^/?#\s"\\]*@`)
	// authorizationLine matches an Authorization header that a text quotes.
	authorizationLine = regexp.MustCompile(`(?i)((?:^|[^a-z0-9/])authorization[ \t]*:[ \t]*)[^\s][^\r\n]*`)
	// parameterStart matches the name of a parameter of a form or an address, up to its value. The & before it
	// can be written as in HTML, as &amp;, or as in JSON, as \u0026.
	parameterStart = regexp.MustCompile(`(?:^|[?#\s"']|(?:&|\\u0026)(?:amp;)?)([^=&?#\s"'\\]+)=`)
	// partStart matches the head of a part of a multipart form.
	partStart = regexp.MustCompile(`(?i)\bname="([^"]*)"[^\r\n]*\r\n(?:[^\r\n]+\r\n)*\r\n`)
	// fieldStart matches the name of a JSON field, up to its value.
	fieldStart = regexp.MustCompile(`"([^"\\]*)\\*"\s*:\s*`)
)

// bodyLogLimit is the most of a text body the log shows, in bytes.
const bodyLogLimit = 64 << 10

// credentialHeaders are the headers whose values are always redacted, in lower case. True marks a header
// whose value may start with an authentication scheme, which stays readable.
var credentialHeaders = map[string]bool{
	"authorization":       true,
	"proxy-authorization": true,
	"api-key":             false,
	"x-api-key":           false,
	"cookie":              false,
	"set-cookie":          false,
}

// authSchemes are the authentication schemes, in lower case, that stay readable in the log. The first
// word of any other value may be part of the secret, so such a value is redacted whole.
var authSchemes = []string{
	"apikey", "api-key", "aws4-hmac-sha256", "basic", "bearer", "digest", "dpop", "gnap", "hoba", "key",
	"mutual", "negotiate", "ntlm", "oauth", "privatetoken", "scram-sha-1", "scram-sha-256", "token", "vapid",
}

// Middleware returns the middleware that logs each request and response, with credentials redacted. The
// API and the caller still receive the originals. A body is never held back: the log notes it as it passes
// through, and shows it once it has been read to its end or closed. It shows the start of a text body, and
// only the type and size of any other.
func (l *RequestLogger) Middleware() Middleware {
	return func(req *http.Request, next MiddlewareNext) (*http.Response, error) {
		l.logRequest(req)
		resp, err := next(req)
		if err != nil || resp == nil {
			return resp, err
		}
		l.logResponse(resp)
		return resp, nil
	}
}

// logRequest logs a request without its body, which is logged as the API receives it.
func (l *RequestLogger) logRequest(req *http.Request) {
	host := req.Host
	if host == "" {
		host = req.URL.Host
	}
	log.Printf("Request:\n%s %s HTTP/%d.%d\r\nHost: %s\r\n%s",
		req.Method, l.redactURL(req.URL), req.ProtoMajor, req.ProtoMinor, host, l.renderHeader(req.Header))
	req.Body = l.watchBody("Request body", req.Header, req.Body)
}

// logResponse logs a response without its body, which is logged as the caller reads it.
func (l *RequestLogger) logResponse(resp *http.Response) {
	status := resp.Status
	if status == "" {
		status = fmt.Sprintf("%d %s", resp.StatusCode, http.StatusText(resp.StatusCode))
	}
	log.Printf("Response:\nHTTP/%d.%d %s\r\n%s",
		resp.ProtoMajor, resp.ProtoMinor, hideControls(status), l.renderHeader(resp.Header))
	resp.Body = l.watchBody("Response body", resp.Header, resp.Body)
}

// renderHeader writes a header set as HTTP text, with credentials redacted.
func (l *RequestLogger) renderHeader(header http.Header) string {
	var text strings.Builder
	// Writing to a strings.Builder cannot fail.
	_ = l.redactHeader(header).Write(&text)
	return hideControls(text.String())
}

// hideControls replaces the characters that could control the terminal the log is read on, such as those of an
// escape sequence, in text a server chose. White space stays.
func hideControls(text string) string {
	return strings.Map(func(char rune) rune {
		if unicode.IsControl(char) && !unicode.IsSpace(char) {
			return unicode.ReplacementChar
		}
		return char
	}, strings.ToValidUTF8(text, string(unicode.ReplacementChar)))
}

// redactHeader returns a copy of a header set with the value of each credential header redacted, and the
// secrets that any other value quotes.
func (l *RequestLogger) redactHeader(header http.Header) http.Header {
	copied := header.Clone()
	for name, values := range copied {
		mayHaveScheme, isCredential := credentialHeaders[strings.ToLower(name)]
		if !isCredential && !secretHeader.MatchString(name) && !slices.ContainsFunc(l.credentials.Headers, func(own string) bool {
			return strings.EqualFold(own, name)
		}) {
			for index, value := range values {
				values[index] = l.redactSecretFields(value)
			}
			continue
		}
		for index, value := range values {
			values[index] = redacted
			scheme, _, hasScheme := strings.Cut(strings.TrimSpace(value), " ")
			if mayHaveScheme && hasScheme && slices.Contains(authSchemes, strings.ToLower(scheme)) {
				values[index] = scheme + " " + redacted
			}
		}
	}
	return copied
}

// redactURL returns the path and query of a URL as sent, with the value of each credential parameter
// redacted.
func (l *RequestLogger) redactURL(target *url.URL) string {
	copied := *target
	parameters := strings.Split(copied.RawQuery, "&")
	for index, parameter := range parameters {
		name, _, hasValue := strings.Cut(parameter, "=")
		if hasValue && l.isCredentialParameter(name) {
			parameters[index] = name + "=" + redacted
		}
	}
	copied.RawQuery = strings.Join(parameters, "&")
	return l.redactSecretFields(copied.RequestURI())
}

// isCredentialParameter tells whether a query parameter name, escaped as in a URL, carries a credential.
func (l *RequestLogger) isCredentialParameter(escapedName string) bool {
	if slices.Contains(l.credentials.QueryParams, escapedName) {
		return true
	}
	name, err := url.QueryUnescape(escapedName)
	return err == nil && slices.Contains(l.credentials.QueryParams, name)
}

// watchedBody passes a body through unchanged, and logs it once when it ends or is closed.
type watchedBody struct {
	io.ReadCloser
	logger      *RequestLogger
	title       string // what the log calls the body
	contentType string // the type its message declares, if any

	mutex    sync.Mutex // a transport may close a body while it still reads it
	start    []byte     // the first bytes, up to bodyLogLimit
	size     int64      // how many bytes have passed
	isLogged bool
}

// watchBody returns a body that is logged as it is read. A missing body stays as it is.
func (l *RequestLogger) watchBody(title string, header http.Header, body io.ReadCloser) io.ReadCloser {
	if body == nil || body == http.NoBody {
		return body
	}
	return &watchedBody{ReadCloser: body, logger: l, title: title, contentType: header.Get("Content-Type")}
}

// Read passes on the next bytes and notes them. The end of the body, or an error, logs it.
func (b *watchedBody) Read(buffer []byte) (int, error) {
	count, err := b.ReadCloser.Read(buffer)
	b.mutex.Lock()
	b.size += int64(count)
	b.start = append(b.start, buffer[:min(count, bodyLogLimit-len(b.start))]...)
	b.mutex.Unlock()
	if err != nil {
		b.logOnce()
	}
	return count, err
}

// Close closes the body, and logs what was read of it.
func (b *watchedBody) Close() error {
	b.logOnce()
	return b.ReadCloser.Close()
}

// logOnce logs the body as far as it has been read, the first time it is called.
func (b *watchedBody) logOnce() {
	b.mutex.Lock()
	defer b.mutex.Unlock()
	if b.isLogged || b.size == 0 {
		return
	}
	b.isLogged = true
	log.Printf("%s:\n%s", b.title, b.logger.describeBody(b.start, b.size, b.contentType))
}

// describeBody returns the start of a text body, with a note when it is cut, or the type and size of any
// other body.
func (l *RequestLogger) describeBody(start []byte, size int64, contentType string) string {
	isCut := size > int64(len(start))
	if isCut {
		start = dropSplitCharacter(start)
	}
	if !isText(start) {
		if contentType == "" {
			contentType = "no declared type"
		}
		return fmt.Sprintf("[binary content: %s, %d bytes]", contentType, size)
	}
	if isCut {
		return fmt.Sprintf("%s\n[cut: this body is %d bytes long, and only its first %d are shown]",
			l.redactSecretFields(string(start)), size, len(start))
	}
	return l.redactSecretFields(string(start))
}

// redactSecretFields hides the value of each field that holds a secret, in the
// JSON, form or multipart text of a message, or in an address or an Authorization
// header it quotes.
func (l *RequestLogger) redactSecretFields(text string) string {
	text = userInfo.ReplaceAllString(text, "://")
	text = authorizationLine.ReplaceAllString(text, "${1}"+redacted)
	text = hideValues(text, parameterStart, redacted, func(name, rest string) int {
		if unescaped, err := url.QueryUnescape(name); err == nil {
			name = unescaped
		}
		if !l.isSecretName(name) {
			return -1
		}
		return lengthUntil(strings.IndexAny(rest, "&\"\\ \t\r\n\f"), rest)
	})
	text = hideValues(text, partStart, redacted, func(name, rest string) int {
		if !l.isSecretName(name) {
			return -1
		}
		return lengthUntil(strings.Index(rest, "\r\n--"), rest)
	})
	lists := map[int]bool{}
	return hideValues(text, fieldStart, `"`+redacted+`"`, func(name, rest string) int {
		if !l.isSecretName(name) || authorizationName.MatchString(name) && !startsWithText(text, len(text)-len(rest), lists) {
			return -1
		}
		return jsonValueLength(rest)
	})
}

// isSecretName tells whether a field holds a secret, in any API or in this one. A
// nested field of a form counts by its last part too.
func (l *RequestLogger) isSecretName(name string) bool {
	last := strings.TrimRight(name, "]")
	last = last[strings.LastIndexAny(last, "[.")+1:]
	return secretName.MatchString(name) || authorizationName.MatchString(name) ||
		slices.ContainsFunc(l.credentials.QueryParams, func(own string) bool {
			return strings.EqualFold(own, name) || strings.EqualFold(own, last)
		})
}

// hideValues writes hidden in place of the value after each match of start, whose
// group is the value's name. measure returns the length of the value that rest
// starts with, or -1 for a value that is no secret.
func hideValues(text string, start *regexp.Regexp, hidden string, measure func(name, rest string) int) string {
	var safe strings.Builder
	shown := 0
	for _, match := range start.FindAllStringSubmatchIndex(text, -1) {
		if match[0] < shown {
			continue // It lies in a value that is hidden already.
		}
		if length := measure(text[match[2]:match[3]], text[match[1]:]); length >= 0 {
			safe.WriteString(text[shown:match[1]] + hidden)
			shown = match[1] + length
		}
	}
	safe.WriteString(text[shown:])
	return safe.String()
}

// lengthUntil returns the length of the value that ends at an index of rest, or
// all of rest when the index is -1.
func lengthUntil(index int, rest string) int {
	if index < 0 {
		return len(rest)
	}
	return index
}

// startsWithText tells whether the JSON value at an offset of text is a text, or a
// list that holds one. A list that cannot be read counts as one. An authorization
// that is anything else, such as that of a card payment, is no credential. lists
// holds the answer for each list that has been read, by its offset.
func startsWithText(text string, offset int, lists map[int]bool) bool {
	if offset == len(text) || text[offset] != '[' {
		return strings.HasPrefix(text[offset:], `"`) || strings.HasPrefix(text[offset:], `\`)
	}
	if _, isRead := lists[offset]; !isRead {
		readLists(text, offset, lists)
	}
	return lists[offset]
}

// readLists reads the JSON list at an offset of text once, and notes for it and
// for every list in it whether it holds a text itself.
func readLists(text string, offset int, lists map[int]bool) {
	decoder := json.NewDecoder(strings.NewReader(text[offset:]))
	var open []int // where each list or object that is being read starts
	for {
		token, err := decoder.Token()
		if err != nil {
			for _, start := range open {
				lists[start] = true
			}
			return
		}
		switch token {
		case json.Delim('['), json.Delim('{'):
			start := offset + int(decoder.InputOffset()) - 1
			lists[start] = false
			open = append(open, start)
		case json.Delim(']'), json.Delim('}'):
			open = open[:len(open)-1]
		default:
			if _, isText := token.(string); isText {
				lists[open[len(open)-1]] = true
			}
		}
		if len(open) == 0 {
			return
		}
	}
}

// jsonValueLength returns the length of the JSON value that text starts with. A value that cannot be read, such
// as one cut short, counts as all of text.
func jsonValueLength(text string) int {
	decoder := json.NewDecoder(strings.NewReader(text))
	var value json.RawMessage
	if err := decoder.Decode(&value); err != nil {
		return len(text)
	}
	return int(decoder.InputOffset())
}

// dropSplitCharacter removes the first bytes of a character that a cut has split from the end of a text.
func dropSplitCharacter(text []byte) []byte {
	for index := len(text) - 1; index >= max(0, len(text)-utf8.UTFMax); index-- {
		if utf8.RuneStart(text[index]) {
			if !utf8.FullRune(text[index:]) {
				return text[:index]
			}
			break
		}
	}
	return text
}

// isText tells whether content is safe to show: valid UTF-8 with no control characters but white space.
// The content decides, not its declared type, which may be missing or wrong.
func isText(content []byte) bool {
	return utf8.Valid(content) && !strings.ContainsFunc(string(content), func(char rune) bool {
		return unicode.IsControl(char) && !unicode.IsSpace(char)
	})
}
