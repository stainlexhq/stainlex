// Package debugmiddleware logs each request and response of a generated CLI run with `--debug`,
// with credentials redacted.
package debugmiddleware

import (
	"bytes"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"slices"
	"strings"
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
// API and the caller still receive the originals. An event stream is logged without its body, because
// reading it would hold the events back.
func (l *RequestLogger) Middleware() Middleware {
	return func(req *http.Request, next MiddlewareNext) (*http.Response, error) {
		if err := l.logRequest(req); err != nil {
			return nil, err
		}
		resp, err := next(req)
		if err != nil || resp == nil {
			return resp, err
		}
		l.logResponse(resp)
		return resp, nil
	}
}

// logRequest logs a request and leaves its body readable again.
func (l *RequestLogger) logRequest(req *http.Request) error {
	content, err := peekBody(&req.Body)
	if err != nil {
		req.Body.Close()
		return fmt.Errorf("cannot read the request body for the debug log: %w", err)
	}
	host := req.Host
	if host == "" {
		host = req.URL.Host
	}
	startLine := fmt.Sprintf("%s %s HTTP/%d.%d\r\nHost: %s",
		req.Method, l.redactURL(req.URL), req.ProtoMajor, req.ProtoMinor, host)
	log.Printf("Request:\n%s", l.renderMessage(startLine, req.Header, content))
	return nil
}

// logResponse logs a response and leaves its body readable again. When the body breaks off, the part
// that arrived is logged, and the caller meets the same error after that part.
func (l *RequestLogger) logResponse(resp *http.Response) {
	var content []byte
	if !isEventStream(resp.Header) {
		content, _ = peekBody(&resp.Body)
	}
	status := resp.Status
	if status == "" {
		status = fmt.Sprintf("%d %s", resp.StatusCode, http.StatusText(resp.StatusCode))
	}
	startLine := fmt.Sprintf("HTTP/%d.%d %s", resp.ProtoMajor, resp.ProtoMinor, status)
	log.Printf("Response:\n%s", l.renderMessage(startLine, resp.Header, content))
}

// renderMessage writes a message as HTTP text, with credential headers redacted.
func (l *RequestLogger) renderMessage(startLine string, header http.Header, content []byte) string {
	var text strings.Builder
	text.WriteString(startLine + "\r\n")
	// Writing to a strings.Builder cannot fail.
	_ = l.redactHeader(header).Write(&text)
	text.WriteString("\r\n")
	text.Write(content)
	return text.String()
}

// redactHeader returns a copy of a header set with the value of each credential header redacted.
func (l *RequestLogger) redactHeader(header http.Header) http.Header {
	copied := header.Clone()
	for name, values := range copied {
		mayHaveScheme, isCredential := credentialHeaders[strings.ToLower(name)]
		if !isCredential && !slices.ContainsFunc(l.credentials.Headers, func(own string) bool {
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
	return copied.RequestURI()
}

// isCredentialParameter tells whether a query parameter name, escaped as in a URL, carries a credential.
func (l *RequestLogger) isCredentialParameter(escapedName string) bool {
	if slices.Contains(l.credentials.QueryParams, escapedName) {
		return true
	}
	name, err := url.QueryUnescape(escapedName)
	return err == nil && slices.Contains(l.credentials.QueryParams, name)
}

// isEventStream tells whether a response streams server-sent events.
func isEventStream(header http.Header) bool {
	mediaType, _, _ := strings.Cut(header.Get("Content-Type"), ";")
	return strings.EqualFold(strings.TrimSpace(mediaType), "text/event-stream")
}

// replayedBody reads a body again from its start and closes the original.
type replayedBody struct {
	io.Reader
	io.Closer
}

// failedReader reports the error a body ended with.
type failedReader struct{ err error }

// Read returns the error.
func (r failedReader) Read([]byte) (int, error) { return 0, r.err }

// peekBody returns a body's content and replaces the body with one that reads the same: the content, then
// the read error if there was one. A missing body stays as it is.
func peekBody(body *io.ReadCloser) ([]byte, error) {
	original := *body
	if original == nil || original == http.NoBody {
		return nil, nil
	}
	content, err := io.ReadAll(original)
	var replay io.Reader = bytes.NewReader(content)
	if err != nil {
		replay = io.MultiReader(replay, failedReader{err})
	}
	*body = replayedBody{Reader: replay, Closer: original}
	return content, err
}
