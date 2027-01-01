// File generated from our OpenAPI spec by Stainless. See CONTRIBUTING.md for details.

package requestconfig

import (
	"net/http"
	"time"
)

// stainlex:slot default-request-timeout

// WithDefaultRequestTimeout limits each attempt of a request to the client's
// default timeout. An option applied later replaces it, and a timeout of 0
// removes it.
//
// A request whose response body the caller reads, such as a stream, gets no
// default timeout: a request's timeout runs until the body is closed, so it
// would end a long stream.
func WithDefaultRequestTimeout() RequestOption {
	return RequestOptionFunc(func(r *RequestConfig) error {
		if _, isRawResponse := r.ResponseBodyInto.(**http.Response); !isRawResponse {
			r.RequestTimeout = defaultRequestTimeout
		}
		return nil
	})
}
