// Package option stands in for the Go SDK's option package when the CLI runtime is tested without an SDK.
// Each function has the SDK's signature; Send makes the request they describe, as the SDK does.
package option

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/url"
)

// Request is what the options describe.
type Request struct {
	Query       url.Values
	Header      http.Header
	Body        io.Reader
	Middlewares []Middleware
	BaseURL     string
}

type (
	RequestOption  func(*Request) error
	MiddlewareNext = func(*http.Request) (*http.Response, error)
	Middleware     = func(*http.Request, MiddlewareNext) (*http.Response, error)
)

func WithHeader(key, value string) RequestOption {
	return func(r *Request) error { r.Header.Set(key, value); return nil }
}

func WithBaseURL(base string) RequestOption {
	return func(r *Request) error { r.BaseURL = base; return nil }
}

func WithQueryAdd(key, value string) RequestOption {
	return func(r *Request) error { r.Query.Add(key, value); return nil }
}

func WithQueryDel(key string) RequestOption {
	return func(r *Request) error { r.Query.Del(key); return nil }
}

func WithMiddleware(middlewares ...Middleware) RequestOption {
	return func(r *Request) error { r.Middlewares = append(r.Middlewares, middlewares...); return nil }
}

func WithRequestBody(contentType string, body any) RequestOption {
	return func(r *Request) error {
		switch content := body.(type) {
		case io.Reader:
			r.Body = content
		case []byte:
			r.Body = bytes.NewBuffer(content)
		default:
			return fmt.Errorf("body must be a byte slice or implement io.Reader")
		}
		return WithHeader("Content-Type", contentType)(r)
	}
}

// Describe returns what the options describe.
func Describe(options ...RequestOption) (Request, error) {
	described := Request{Query: url.Values{}, Header: http.Header{}}
	for _, option := range options {
		if err := option(&described); err != nil {
			return described, err
		}
	}
	return described, nil
}

// Send sends a POST request with the options to an address.
func Send(address string, options ...RequestOption) (*http.Response, error) {
	described, err := Describe(options...)
	if err != nil {
		return nil, err
	}
	request, err := http.NewRequest(http.MethodPost, address, described.Body)
	if err != nil {
		return nil, err
	}
	request.URL.RawQuery = described.Query.Encode()
	request.Header = described.Header
	handler := MiddlewareNext(http.DefaultClient.Do)
	for index := len(described.Middlewares) - 1; index >= 0; index-- {
		middleware, next := described.Middlewares[index], handler
		handler = func(request *http.Request) (*http.Response, error) { return middleware(request, next) }
	}
	return handler(request)
}
