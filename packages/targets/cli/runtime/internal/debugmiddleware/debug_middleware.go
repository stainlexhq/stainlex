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

// secretFieldNames matches the names of the fields that hold a secret in any API, as a body or an address
// writes them.
const secretFieldNames = `(?:access(?:_|%5F)token|authorization|client(?:_|%5F)secret|refresh(?:_|%5F)token)`

var (
	// secretHeader matches a header named after such a field, such as X-Acme-Access-Token.
	secretHeader = regexp.MustCompile(`(?i)(?:access|refresh)[-_]token|client[-_]secret`)
	// secretParameter matches such a field of a form or an address, nested or not, and its value.
	secretParameter = regexp.MustCompile(`(?i)((?:^|[?&#\s".\[]|%5B|\\u0026)` + secretFieldNames + `(?:\]|%5D)*=)[^&\s"\\]*`)
	// secretPart matches such a part of a multipart form.
	secretPart = regexp.MustCompile(`(?is)(name="(?:[^"]*[.\[])?` + secretFieldNames + `\]*"[^\r\n]*\r\n(?:[^\r\n]+\r\n)*\r\n).*?(\r\n--|$)`)
	// secretKey matches the name of such a JSON field, up to its value.
	secretKey = regexp.MustCompile(`(?i)"` + secretFieldNames + `\\*"\s*:\s*`)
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
	req.Body = watchBody("Request body", req.Header, req.Body)
}

// logResponse logs a response without its body, which is logged as the caller reads it.
func (l *RequestLogger) logResponse(resp *http.Response) {
	status := resp.Status
	if status == "" {
		status = fmt.Sprintf("%d %s", resp.StatusCode, http.StatusText(resp.StatusCode))
	}
	log.Printf("Response:\nHTTP/%d.%d %s\r\n%s",
		resp.ProtoMajor, resp.ProtoMinor, hideControls(status), l.renderHeader(resp.Header))
	resp.Body = watchBody("Response body", resp.Header, resp.Body)
}

// renderHeader writes a header set as HTTP text, with credentials redacted.
func (l *RequestLogger) renderHeader(header http.Header) string {
	var text strings.Builder
	// Writing to a strings.Builder cannot fail.
	_ = l.redactHeader(header).Write(&text)
	return hideControls(redactSecretFields(text.String()))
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

// redactHeader returns a copy of a header set with the value of each credential header redacted.
func (l *RequestLogger) redactHeader(header http.Header) http.Header {
	copied := header.Clone()
	for name, values := range copied {
		mayHaveScheme, isCredential := credentialHeaders[strings.ToLower(name)]
		if !isCredential && !secretHeader.MatchString(name) && !slices.ContainsFunc(l.credentials.Headers, func(own string) bool {
			return strings.EqualFold(own, name)
		}) {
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
	return redactSecretFields(copied.RequestURI())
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
	title       string // what the log calls the body
	contentType string // the type its message declares, if any

	mutex    sync.Mutex // a transport may close a body while it still reads it
	start    []byte     // the first bytes, up to bodyLogLimit
	size     int64      // how many bytes have passed
	isLogged bool
}

// watchBody returns a body that is logged as it is read. A missing body stays as it is.
func watchBody(title string, header http.Header, body io.ReadCloser) io.ReadCloser {
	if body == nil || body == http.NoBody {
		return body
	}
	return &watchedBody{ReadCloser: body, title: title, contentType: header.Get("Content-Type")}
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
	log.Printf("%s:\n%s", b.title, describeBody(b.start, b.size, b.contentType))
}

// describeBody returns the start of a text body, with a note when it is cut, or the type and size of any
// other body.
func describeBody(start []byte, size int64, contentType string) string {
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
			redactSecretFields(string(start)), size, len(start))
	}
	return redactSecretFields(string(start))
}

// redactSecretFields replaces the value of each field that holds a secret, in the JSON, form or multipart text
// of a message, or in an address it quotes.
func redactSecretFields(text string) string {
	text = secretParameter.ReplaceAllString(text, "${1}"+redacted)
	text = secretPart.ReplaceAllString(text, "${1}"+redacted+"${2}")
	var safe strings.Builder
	shown := 0
	for _, key := range secretKey.FindAllStringIndex(text, -1) {
		if key[0] < shown {
			continue // It lies in a value that is hidden already.
		}
		safe.WriteString(text[shown:key[1]] + `"` + redacted + `"`)
		shown = key[1] + jsonValueLength(text[key[1]:])
	}
	safe.WriteString(text[shown:])
	return safe.String()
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
