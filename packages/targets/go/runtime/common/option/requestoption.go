// File generated from our OpenAPI spec by Stainless. See CONTRIBUTING.md for details.

package option

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"stainlex.invalid/runtime/internal/requestconfig"
	"github.com/tidwall/sjson"
)

// RequestOption is an option for the requests made by the stainlexsdk API Client.
// It can be given to the client, to a service or to a single method; the
// [README] explains this functional options pattern.
//
// [README]: https://pkg.go.dev/stainlex.invalid/runtime#readme-requestoptions
type RequestOption = requestconfig.RequestOption

// WithBaseURL sets the base URL that request paths are resolved against. A
// path that does not end in a slash gets one.
//
// Use only a base URL you trust.
func WithBaseURL(base string) RequestOption {
	u, err := url.Parse(base)
	if err == nil && u.Path != "" && !strings.HasSuffix(u.Path, "/") {
		u.Path += "/"
	}
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		if err != nil {
			return fmt.Errorf("requestoption: WithBaseURL failed to parse url %s", err)
		}
		r.BaseURL = u
		return nil
	})
}

// HTTPClient sends requests. It is usually an [*http.Client], but any type
// with a Do method works.
//
// Rather than a new implementation, prefer an [*http.Client] with a custom
// [http.RoundTripper] as its transport.
type HTTPClient interface {
	Do(*http.Request) (*http.Response, error)
}

// WithHTTPClient sets the client that sends requests, in place of the SDK's
// default client.
//
// Prefer an [*http.Client] with a custom [http.RoundTripper] as its transport
// to a new implementation of [HTTPClient].
func WithHTTPClient(client HTTPClient) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		if client == nil {
			return fmt.Errorf("requestoption: custom http client cannot be nil")
		}
		if httpClient, ok := client.(*http.Client); ok {
			r.HTTPClient = httpClient
			r.CustomHTTPDoer = nil
		} else {
			r.CustomHTTPDoer = client
		}
		return nil
	})
}

// MiddlewareNext passes a request on to the next middleware in the chain, or
// to the client after the last one.
type MiddlewareNext = func(*http.Request) (*http.Response, error)

// Middleware sees each request, may change it, and passes it on by calling
// next.
type Middleware = func(*http.Request, MiddlewareNext) (*http.Response, error)

// WithMiddleware adds middlewares, which see each request in the order they
// are given.
func WithMiddleware(middlewares ...Middleware) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		r.Middlewares = append(r.Middlewares, middlewares...)
		return nil
	})
}

// WithMaxRetries sets how many times a failed request is retried. With 0, a
// request is sent once. The default is 2.
//
// WithMaxRetries panics when retries is negative.
func WithMaxRetries(retries int) RequestOption {
	if retries < 0 {
		panic("option: cannot have fewer than 0 retries")
	}
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		r.MaxRetries = retries
		return nil
	})
}

// WithHeader sets a header, replacing any value it has.
func WithHeader(key, value string) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		r.Request.Header.Set(key, value)
		return nil
	})
}

// WithHeaderAdd adds a value to a header, after any values it has.
func WithHeaderAdd(key, value string) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		r.Request.Header.Add(key, value)
		return nil
	})
}

// WithHeaderDel removes every value of a header.
func WithHeaderDel(key string) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		r.Request.Header.Del(key)
		return nil
	})
}

// updateQuery returns an option that changes the request's query.
func updateQuery(update func(url.Values)) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		query := r.Request.URL.Query()
		update(query)
		r.Request.URL.RawQuery = query.Encode()
		return nil
	})
}

// WithQuery sets a query parameter, replacing any value it has.
func WithQuery(key, value string) RequestOption {
	return updateQuery(func(query url.Values) { query.Set(key, value) })
}

// WithQueryAdd adds a value to a query parameter, after any values it has.
func WithQueryAdd(key, value string) RequestOption {
	return updateQuery(func(query url.Values) { query.Add(key, value) })
}

// WithQueryDel removes every value of a query parameter.
func WithQueryDel(key string) RequestOption {
	return updateQuery(func(query url.Values) { query.Del(key) })
}

// WithJSONSet sets a value in the JSON body, at a key in the [sjson format].
// It starts a body when there is none, and fails on a body that is not
// JSON in a [*bytes.Buffer]. The edited body replaces any body the request
// already carries, so it is sent on a cloned request too.
//
// [sjson format]: https://github.com/tidwall/sjson
func WithJSONSet(key string, value any) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		var content []byte
		if r.Body != nil {
			buffer, ok := r.Body.(*bytes.Buffer)
			if !ok {
				return fmt.Errorf("cannot use WithJSONSet on a body that is not serialized as *bytes.Buffer")
			}
			content = buffer.Bytes()
		}
		content, err := sjson.SetBytes(content, key, value)
		if err != nil {
			return err
		}
		r.Body = bytes.NewBuffer(content)
		discardBuiltBody(r)
		return nil
	})
}

// WithJSONDel removes the value at a key in the [sjson format] from the JSON
// body. It fails on a body that is not JSON in a [*bytes.Buffer]. The edited
// body replaces any body the request already carries.
//
// [sjson format]: https://github.com/tidwall/sjson
func WithJSONDel(key string) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		buffer, ok := r.Body.(*bytes.Buffer)
		if !ok {
			return fmt.Errorf("cannot use WithJSONDel on a body that is not serialized as *bytes.Buffer")
		}
		content, err := sjson.DeleteBytes(buffer.Bytes(), key)
		if err != nil {
			return err
		}
		r.Body = bytes.NewBuffer(content)
		discardBuiltBody(r)
		return nil
	})
}

// discardBuiltBody drops the body already attached to the request, as on a
// cloned request, so that Execute attaches the edited one in its place.
func discardBuiltBody(r *requestconfig.RequestConfig) {
	if r.Request == nil {
		return
	}
	r.Request.Body = nil
	r.Request.GetBody = nil
	r.Request.ContentLength = 0
}

// WithResponseBodyInto decodes the response body into dst, in place of the
// method's own result.
func WithResponseBodyInto(dst any) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		r.ResponseBodyInto = dst
		return nil
	})
}

// WithResponseInto stores the [*http.Response] at dst.
func WithResponseInto(dst **http.Response) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		r.ResponseInto = dst
		return nil
	})
}

// WithRequestBody sends body, an [io.Reader] or a []byte, as the request body
// with the given content type.
func WithRequestBody(contentType string, body any) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		switch content := body.(type) {
		case io.Reader:
			r.Body = content
		case []byte:
			r.Body = bytes.NewBuffer(content)
		default:
			return fmt.Errorf("body must be a byte slice or implement io.Reader")
		}
		return r.Apply(WithHeader("Content-Type", contentType))
	})
}

// WithRequestTimeout limits each attempt of a request. A context deadline
// limits all the attempts together, so this should be shorter.
func WithRequestTimeout(dur time.Duration) RequestOption {
	return requestconfig.RequestOptionFunc(func(r *requestconfig.RequestConfig) error {
		r.RequestTimeout = dur
		return nil
	})
}

// stainlex:slot client-options
