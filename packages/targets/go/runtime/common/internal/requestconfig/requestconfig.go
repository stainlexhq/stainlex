// File generated from our OpenAPI spec by Stainless. See CONTRIBUTING.md for details.

package requestconfig

import (
	"bytes"
	"context"
	// stainlex:slot retry-imports
	"fmt"
	"io"
	"math"
	"math/rand"
	"mime"
	"net/http"
	"net/url"
	"runtime"
	"strconv"
	"strings"
	"time"

	"stainlex.invalid/runtime/internal"
	"stainlex.invalid/runtime/internal/apierror"
	"stainlex.invalid/runtime/internal/apiform"
	// stainlex:slot surface-imports
)

const (
	retryCountHeader   = "X-Stainless-Retry-Count"
	timeoutHeader      = "X-Stainless-Timeout"
	shouldRetryHeader  = "x-should-retry"
	defaultContentType = "application/json"
)

func getDefaultHeaders() map[string]string {
	return map[string]string{
		"User-Agent": fmt.Sprintf("StainlexClient/Go %s", internal.PackageVersion),
	}
}

func getNormalizedOS() string {
	switch runtime.GOOS {
	case "ios":
		return "iOS"
	case "android":
		return "Android"
	case "darwin":
		return "MacOS"
	case "window":
		return "Windows"
	case "freebsd":
		return "FreeBSD"
	case "openbsd":
		return "OpenBSD"
	case "linux":
		return "Linux"
	}
	return "Other:" + runtime.GOOS
}

func getNormalizedArchitecture() string {
	switch runtime.GOARCH {
	case "386":
		return "x32"
	case "amd64":
		return "x64"
	case "arm", "arm64":
		return runtime.GOARCH
	}
	return "other:" + runtime.GOARCH
}

func getPlatformProperties() map[string]string {
	return map[string]string{
		"X-Stainless-Lang":            "go",
		"X-Stainless-Package-Version": internal.PackageVersion,
		"X-Stainless-OS":              getNormalizedOS(),
		"X-Stainless-Arch":            getNormalizedArchitecture(),
		"X-Stainless-Runtime":         "go",
		"X-Stainless-Runtime-Version": runtime.Version(),
	}
}

// RequestOption changes a [RequestConfig] before its request is sent.
type RequestOption interface {
	Apply(*RequestConfig) error
}

// RequestOptionFunc is a [RequestOption] applied to every request.
type RequestOptionFunc func(*RequestConfig) error

// PreRequestOptionFunc is a [RequestOption] that is also applied by
// [PreRequestOptions], before a request exists.
type PreRequestOptionFunc func(*RequestConfig) error

func (s RequestOptionFunc) Apply(r *RequestConfig) error    { return s(r) }
func (s PreRequestOptionFunc) Apply(r *RequestConfig) error { return s(r) }

// encodeBody turns a request's params into the body to send. Each encoding the
// params support is tried in turn, and a later one replaces an earlier one; a
// query encoding adds to the URL instead. Params with none of them are sent as
// JSON. It returns the body, its content type and the URL to request.
func encodeBody(u string, body any) (io.Reader, string, string, error) {
	var reader io.Reader
	contentType := defaultContentType
	isEncoded := false

	if marshaler, ok := body.(json.Marshaler); ok {
		content, err := marshaler.MarshalJSON()
		if err != nil {
			return nil, "", "", err
		}
		reader, isEncoded = bytes.NewBuffer(content), true
	}
	if marshaler, ok := body.(apiform.Marshaler); ok {
		content, multipartType, err := marshaler.MarshalMultipart()
		if err != nil {
			return nil, "", "", err
		}
		reader, contentType, isEncoded = bytes.NewBuffer(content), multipartType, true
	}
	if queryer, ok := body.(apiquery.Queryer); ok {
		// stainlex:slot query-encoding
	}
	if content, ok := body.([]byte); ok {
		reader, isEncoded = bytes.NewBuffer(content), true
	}
	if bodyReader, ok := body.(io.Reader); ok {
		reader, isEncoded = bodyReader, true
	}

	if body != nil && !isEncoded {
		buffer := &bytes.Buffer{}
		encoder := json.NewEncoder(buffer)
		// stainlex:slot escape-html
		if err := encoder.Encode(body); err != nil {
			return nil, "", "", err
		}
		reader = buffer
	}
	return reader, contentType, u, nil
}

// appendQuery adds an encoded query to a URL, after any query it already has.
func appendQuery(u string, query string) string {
	if query == "" {
		return u
	}
	if parsed, _ := url.Parse(u); parsed.RawQuery != "" {
		parsed.RawQuery += "&" + query
		return parsed.String()
	}
	return u + "?" + query
}

// NewRequestConfig builds the configuration of one request: its body and URL
// from the params, the default and platform headers, two retries, and then
// every option in order.
func NewRequestConfig(ctx context.Context, method string, u string, body any, dst any, opts ...RequestOption) (*RequestConfig, error) {
	reader, contentType, u, err := encodeBody(u, body)
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, method, u, nil)
	if err != nil {
		return nil, err
	}
	if reader != nil {
		req.Header.Set("Content-Type", contentType)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set(retryCountHeader, "0")
	req.Header.Set(timeoutHeader, "0")
	for name, value := range getDefaultHeaders() {
		req.Header.Add(name, value)
	}
	for name, value := range getPlatformProperties() {
		req.Header.Add(name, value)
	}
	// stainlex:slot request-defaults
	cfg := RequestConfig{
		MaxRetries:       2,
		Context:          ctx,
		Request:          req,
		HTTPClient:       http.DefaultClient,
		Body:             reader,
		ResponseBodyInto: dst,
	}
	if err := cfg.Apply(opts...); err != nil {
		return nil, err
	}

	// The options may set a request timeout, so the timeout header is settled
	// only now. A header that is no longer "0" was changed by the caller and is
	// left as it is; with no timeout, the header is not sent.
	if req.Header.Get(timeoutHeader) == "0" {
		if cfg.RequestTimeout == 0 {
			req.Header.Del(timeoutHeader)
		} else {
			req.Header.Set(timeoutHeader, strconv.Itoa(int(cfg.RequestTimeout.Seconds())))
		}
	}
	return &cfg, nil
}
// stainlex:slot surface-functions
// HTTPDoer sends a request: an [*http.Client], or any other implementation.
type HTTPDoer interface {
	Do(req *http.Request) (*http.Response, error)
}

// RequestConfig holds everything about one request.
//
// Its fields are not a stable API: set them through a [RequestOption] where
// one exists.
type RequestConfig struct {
	MaxRetries     int
	RequestTimeout time.Duration
	Context        context.Context
	Request        *http.Request
	BaseURL        *url.URL
	// DefaultBaseURL is the base URL used when no BaseURL is set.
	// stainlex:slot config-fields
	// ResponseBodyInto is where the response body is decoded to, when it is not
	// nil. A *[]byte gets the body unchanged.
	ResponseBodyInto any
	// ResponseInto receives the *http.Response of the request.
	ResponseInto **http.Response
	Body         io.Reader
	// cloneErr is set on a clone whose body could not be read again: Apply
	// and Execute return it, so the clone sends nothing.
	cloneErr error
}

// ErrBodyNotReplayable is returned by a configuration cloned from a request
// whose body could not be read again, such as a page past the first of a
// request sent with a body that is read once.
var ErrBodyNotReplayable = fmt.Errorf("requestconfig: the request body cannot be read again for a new request")

// middleware is the option package's Middleware type, declared again here
// because that package imports this one.
type middleware = func(*http.Request, middlewareNext) (*http.Response, error)

// middlewareNext is the option package's MiddlewareNext type, declared again
// here for the same reason.
type middlewareNext = func(*http.Request) (*http.Response, error)

func applyMiddleware(middleware middleware, next middlewareNext) middlewareNext {
	return func(req *http.Request) (*http.Response, error) {
		return middleware(req, next)
	}
}

// shouldRetry reports whether a request is worth sending again after the
// given response, which is nil after a transport error.
func shouldRetry(req *http.Request, res *http.Response) bool {
	// A body that cannot be read again cannot be sent again.
	if req.Body != nil && req.GetBody == nil {
		return false
	}
	if res == nil {
		return true
	}
	switch res.Header.Get(shouldRetryHeader) {
	case "true":
		return true
	case "false":
		return false
	}
	switch res.StatusCode {
	case http.StatusRequestTimeout, http.StatusConflict, http.StatusTooManyRequests:
		return true
	}
	return res.StatusCode >= http.StatusInternalServerError
}

// parseRetryAfterHeader reads how long the server asks the client to wait:
// Retry-After-Ms in milliseconds, then Retry-After in seconds or as an HTTP
// date. The first header that holds a value it can read wins.
func parseRetryAfterHeader(res *http.Response) (time.Duration, bool) {
	if res == nil {
		return 0, false
	}
	if value := res.Header.Get("Retry-After-Ms"); value != "" {
		if milliseconds, err := strconv.ParseFloat(value, 64); err == nil {
			return time.Duration(milliseconds * float64(time.Millisecond)), true
		}
	}
	value := res.Header.Get("Retry-After")
	if value == "" {
		return 0, false
	}
	if seconds, err := strconv.ParseFloat(value, 64); err == nil {
		return time.Duration(seconds * float64(time.Second)), true
	}
	if date, err := time.Parse(time.RFC1123, value); err == nil {
		return time.Until(date), true
	}
	return 0, false
}

// isBeforeContextDeadline reports whether t comes before the context's
// deadline. A context with no deadline never ends, so the answer is then true.
func isBeforeContextDeadline(t time.Time, ctx context.Context) bool {
	deadline, ok := ctx.Deadline()
	return !ok || t.Before(deadline)
}

// bodyWithTimeout is a response body that ends its request's timeout when it
// is closed, so whoever reads the body later still has the timeout applied.
type bodyWithTimeout struct {
	stop func()
	rc   io.ReadCloser
}

func (b *bodyWithTimeout) Read(p []byte) (int, error) {
	return b.rc.Read(p)
}

func (b *bodyWithTimeout) Close() error {
	err := b.rc.Close()
	b.stop()
	return err
}

// retryDelay is how long to wait before retry number retryCount (from 0). A
// delay the server asks for is used as it is, at least 0; otherwise the delay
// doubles from half a second up to 8 seconds, less up to a quarter at random.
func retryDelay(res *http.Response, retryCount int) time.Duration {
	if retryAfter, ok := parseRetryAfterHeader(res); ok {
		return max(0, retryAfter)
	}
	delay := min(time.Duration(0.5*float64(time.Second)*math.Pow(2, float64(retryCount))), 8*time.Second)
	return delay - time.Duration(rand.Int63n(int64(delay/4)))
}

// resolveRequestURL makes the request's URL absolute against the base URL,
// or the default base URL when none is set.
func (cfg *RequestConfig) resolveRequestURL() error {
	if cfg.BaseURL == nil {
		if cfg.DefaultBaseURL == nil {
			return fmt.Errorf("requestconfig: base url is not set")
		}
		cfg.BaseURL = cfg.DefaultBaseURL
	}
	resolved, err := cfg.BaseURL.Parse(strings.TrimLeft(cfg.Request.URL.String(), "/"))
	if err != nil {
		return err
	}
	cfg.Request.URL = resolved
	return nil
}

// attachBody gives the request its body. An in-memory body can be read again,
// so a retry can send it again; any other reader is sent once.
func (cfg *RequestConfig) attachBody() {
	if cfg.Body == nil || cfg.Request.Body != nil {
		return
	}
	switch body := cfg.Body.(type) {
	case *bytes.Buffer:
		content := body.Bytes()
		cfg.Request.ContentLength = int64(len(content))
		cfg.Request.GetBody = func() (io.ReadCloser, error) {
			return io.NopCloser(bytes.NewReader(content)), nil
		}
	case *bytes.Reader:
		cfg.Request.ContentLength = int64(body.Len())
		cfg.Request.GetBody = func() (io.ReadCloser, error) {
			_, err := body.Seek(0, io.SeekStart)
			return io.NopCloser(body), err
		}
	default:
		if closer, ok := body.(io.ReadCloser); ok {
			cfg.Request.Body = closer
		} else {
			cfg.Request.Body = io.NopCloser(body)
		}
		return
	}
	cfg.Request.Body, _ = cfg.Request.GetBody()
}

// buildHandler chains the middlewares, the first given outermost, in front of
// the HTTP client.
func (cfg *RequestConfig) buildHandler() middlewareNext {
	handler := cfg.HTTPClient.Do
	if cfg.CustomHTTPDoer != nil {
		handler = cfg.CustomHTTPDoer.Do
	}
	for i := len(cfg.Middlewares) - 1; i >= 0; i-- {
		handler = applyMiddleware(cfg.Middlewares[i], handler)
	}
	return handler
}

// sendResult is the outcome of a request's attempts.
type sendResult struct {
	res *http.Response
	err error
	// cancel ends the last attempt's timeout, when it has one.
	cancel context.CancelFunc
	// isInterrupted is set when the attempts stopped before a final response:
	// the context ended, or the body could not be read again.
	isInterrupted bool
}

// send makes the request's attempts: the first, then a retry while the
// response asks for one and retries remain.
func (cfg *RequestConfig) send(handler middlewareNext) sendResult {
	// A retry count header the caller changed is sent as they set it.
	sendsRetryCount := cfg.Request.Header.Get(retryCountHeader) == "0"
	var cancel context.CancelFunc
	for retryCount := 0; ; retryCount++ {
		// The previous attempt's response body is closed by now, so its
		// timeout can end. A middleware or HTTPDoer that keeps that attempt's
		// context would see it end here, not when its timer fires.
		if cancel != nil {
			cancel()
			cancel = nil
		}
		ctx := cfg.Request.Context()
		if cfg.RequestTimeout != 0 && isBeforeContextDeadline(time.Now().Add(cfg.RequestTimeout), ctx) {
			ctx, cancel = context.WithTimeout(ctx, cfg.RequestTimeout)
		}
		req := cfg.Request.Clone(ctx)
		if sendsRetryCount {
			req.Header.Set(retryCountHeader, strconv.Itoa(retryCount))
		}

		res, err := handler(req)
		if ctx.Err() != nil {
			return sendResult{err: ctx.Err(), cancel: cancel, isInterrupted: true}
		}
		// stainlex:slot retry-decision
			return sendResult{res: res, err: err, cancel: cancel}
		}
		if cfg.Request.GetBody != nil {
			if cfg.Request.Body, err = cfg.Request.GetBody(); err != nil {
				return sendResult{err: err, cancel: cancel, isInterrupted: true}
			}
		} else if cfg.Request.Body != nil {
			return sendResult{res: res, err: err, cancel: cancel}
		}
		if res != nil && res.Body != nil {
			_ = res.Body.Close()
		}
		// stainlex:slot retry-wait
		case <-ctx.Done():
			return sendResult{err: ctx.Err(), cancel: cancel, isInterrupted: true}
		case <-time.After(retryDelay(res, retryCount)):
		}
	}
}

// Execute sends the request, retrying as configured, and decodes the response
// into ResponseBodyInto. A response with a status of 400 or more is returned
// as an [*apierror.Error]; a transport error is returned as it is.
func (cfg *RequestConfig) Execute() error {
	if cfg.cloneErr != nil {
		return cfg.cloneErr
	}
	if err := cfg.resolveRequestURL(); err != nil {
		return err
	}
	cfg.attachBody()

	result := cfg.send(cfg.buildHandler())
	cancel := result.cancel
	defer func() {
		// cancel is nil once the response body has taken it over.
		if cancel != nil {
			cancel()
		}
	}()
	if result.isInterrupted {
		return result.err
	}

	// The response is handed over even with an error, to help debugging.
	res, err := result.res, result.err
	if cfg.ResponseInto != nil {
		*cfg.ResponseInto = res
	}
	if responseBodyInto, ok := cfg.ResponseBodyInto.(**http.Response); ok {
		*responseBodyInto = res
	}
	if err != nil {
		return err
	}
	if res.StatusCode >= 400 {
		return cfg.readAPIError(res)
	}

	if _, isRawResponse := cfg.ResponseBodyInto.(**http.Response); cfg.ResponseBodyInto == nil || isRawResponse {
		// The caller reads the body, so the timeout ends when they close it.
		if cancel != nil {
			res.Body = &bodyWithTimeout{rc: res.Body, stop: cancel}
			cancel = nil
		}
		return nil
	}
	return cfg.decodeResponse(res)
}

// readAPIError reads an error response into an [*apierror.Error]. The body is
// put back on the response, so it can still be dumped.
func (cfg *RequestConfig) readAPIError(res *http.Response) error {
	contents, err := io.ReadAll(res.Body)
	_ = res.Body.Close()
	if err != nil {
		return err
	}
	res.Body = io.NopCloser(bytes.NewBuffer(contents))

	apiErr := apierror.Error{Request: cfg.Request, Response: res, StatusCode: res.StatusCode}
	if err := apiErr.UnmarshalJSON(contents); err != nil {
		return err
	}
	return &apiErr
}

// decodeResponse reads the response body into ResponseBodyInto: JSON through
// its decoder, anything else only into a string or a byte slice.
func (cfg *RequestConfig) decodeResponse(res *http.Response) error {
	contents, err := io.ReadAll(res.Body)
	_ = res.Body.Close()
	if err != nil {
		return fmt.Errorf("error reading response body: %w", err)
	}

	contentType := res.Header.Get("content-type")
	mediaType, _, _ := mime.ParseMediaType(contentType)
	if !strings.Contains(mediaType, "application/json") && !strings.HasSuffix(mediaType, "+json") {
		switch dst := cfg.ResponseBodyInto.(type) {
		case *string:
			*dst = string(contents)
		case **string:
			text := string(contents)
			*dst = &text
		case *[]byte:
			*dst = contents
		default:
			return fmt.Errorf("expected destination type of 'string' or '[]byte' for responses with content-type '%s' that is not 'application/json'", contentType)
		}
		return nil
	}

	if dst, ok := cfg.ResponseBodyInto.(*[]byte); ok {
		*dst = contents
		return nil
	}
	if err := json.NewDecoder(bytes.NewReader(contents)).Decode(cfg.ResponseBodyInto); err != nil {
		return fmt.Errorf("error parsing response json: %w", err)
	}
	return nil
}

// ExecuteNewRequest builds a request's configuration and sends it.
func ExecuteNewRequest(ctx context.Context, method string, u string, body any, dst any, opts ...RequestOption) error {
	cfg, err := NewRequestConfig(ctx, method, u, body, dst, opts...)
	if err != nil {
		return err
	}
	return cfg.Execute()
}

// Clone copies the configuration for a new request under ctx, with the body
// read again. Body is kept, so an option such as WithJSONSet edits the body
// the clone sends. When the body cannot be read again, the clone's Apply and
// Execute return [ErrBodyNotReplayable], so a caller that pages on the clone
// gets an error, never a nil configuration.
func (cfg *RequestConfig) Clone(ctx context.Context) *RequestConfig {
	if cfg == nil {
		return nil
	}
	req := cfg.Request.Clone(ctx)
	var cloneErr error
	if req.Body != nil {
		req.Body, cloneErr = readBodyAgain(req)
	}
	clone := &RequestConfig{
		// stainlex:slot clone-fields
	}
	clone.cloneErr = cloneErr
	return clone
}

// readBodyAgain reads a request's body again for a clone, through GetBody. A
// body with no GetBody is read once and cannot be read again.
func readBodyAgain(req *http.Request) (io.ReadCloser, error) {
	if req.GetBody == nil {
		return nil, ErrBodyNotReplayable
	}
	body, err := req.GetBody()
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrBodyNotReplayable, err)
	}
	return body, nil
}

// Apply applies each option in order, and stops at the first error. On a
// clone whose body could not be read again, it returns that error first.
func (cfg *RequestConfig) Apply(opts ...RequestOption) error {
	if cfg.cloneErr != nil {
		return cfg.cloneErr
	}
	for _, opt := range opts {
		if err := opt.Apply(cfg); err != nil {
			return err
		}
	}
	return nil
}

// PreRequestOptions applies only the options of type [PreRequestOptionFunc],
// such as path parameters or global defaults, which must be known before a
// request is built, and returns the configuration they make.
func PreRequestOptions(opts ...RequestOption) (RequestConfig, error) {
	cfg := RequestConfig{}
	for _, opt := range opts {
		if preRequestOpt, ok := opt.(PreRequestOptionFunc); ok {
			if err := preRequestOpt.Apply(&cfg); err != nil {
				return cfg, err
			}
		}
	}
	return cfg, nil
}

// WithDefaultBaseURL sets the base URL used when none is set with WithBaseURL.
// It is meant for the SDK's own environment options; callers use WithBaseURL.
func WithDefaultBaseURL(baseURL string) RequestOption {
	u, err := url.Parse(baseURL)
	return RequestOptionFunc(func(r *RequestConfig) error {
		if err != nil {
			return err
		}
		r.DefaultBaseURL = u
		return nil
	})
}
