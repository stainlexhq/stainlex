// Package debugmiddleware logs each request and response of a generated CLI run with `--debug`,
// with credentials redacted.
package debugmiddleware

import "net/http"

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

// Middleware returns the middleware that logs each request and response.
func (l *RequestLogger) Middleware() Middleware {
	panic("not implemented")
}
