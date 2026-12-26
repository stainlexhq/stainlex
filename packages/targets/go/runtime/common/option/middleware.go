// File generated from our OpenAPI spec by Stainless. See CONTRIBUTING.md for details.

package option

import (
	"encoding/json"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// The headers and the query parameters that carry a credential, whose values the
// debug log hides.
var (
	// stainlex:slot log-credentials
)

// secretFieldNames matches the names of the fields that hold a secret in any
// API, as a body or an address writes them.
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

// WithDebugLog writes each request and response, headers and body, to the
// logger, or to the default logger when logger is nil. The values of
// sensitive headers, query parameters and body fields are hidden.
//
// WithDebugLog is meant for debugging and development, not for production
// code, and its output and signature may change.
func WithDebugLog(logger *log.Logger) RequestOption {
	return WithMiddleware(func(req *http.Request, next MiddlewareNext) (*http.Response, error) {
		if logger == nil {
			logger = log.Default()
		}
		logRequest(logger, req)
		res, err := next(req)
		if err == nil {
			logResponse(logger, res)
		}
		return res, err
	})
}

// logRequest logs a request through a shallow copy whose headers and query are
// masked. Dumping reads the body and leaves a fresh reader in its place, which
// is handed back to the request so it is still sent in full. The request's own
// headers and URL are never touched.
func logRequest(logger *log.Logger, req *http.Request) {
	masked := *req
	masked.Header = maskSensitiveHeaders(req.Header)
	masked.URL = maskSensitiveQueries(req.URL)
	dump, err := httputil.DumpRequest(&masked, true)
	req.Body = masked.Body
	if err == nil {
		logger.Printf("Request Content:\n%s\n", maskSecretFields(string(dump)))
	}
}

// logResponse logs a response the same way, handing the refreshed body back
// so the caller can still read it.
func logResponse(logger *log.Logger, res *http.Response) {
	masked := *res
	masked.Header = maskSensitiveHeaders(res.Header)
	dump, err := httputil.DumpResponse(&masked, true)
	res.Body = masked.Body
	if err == nil {
		logger.Printf("Response Content:\n%s\n", maskSecretFields(string(dump)))
	}
}

// maskSensitiveHeaders builds a new header map from the given one in which
// each value of a sensitive header reads "***", one per original value. Keys
// are matched as stored, in their canonical form.
func maskSensitiveHeaders(headers http.Header) http.Header {
	sensitive := make(map[string]bool, len(sensitiveLogHeaders))
	for _, name := range sensitiveLogHeaders {
		sensitive[http.CanonicalHeaderKey(name)] = true
	}
	masked := make(http.Header, len(headers))
	for key, values := range headers {
		if !sensitive[key] && !secretHeader.MatchString(key) {
			masked[key] = values
			continue
		}
		stars := make([]string, len(values))
		for i := range stars {
			stars[i] = "***"
		}
		masked[key] = stars
	}
	return masked
}

// maskSensitiveQueries returns a copy of a URL in which the value of each
// query parameter that carries a credential reads "***".
func maskSensitiveQueries(address *url.URL) *url.URL {
	masked := *address
	parameters := strings.Split(masked.RawQuery, "&")
	for i, parameter := range parameters {
		escaped, _, hasValue := strings.Cut(parameter, "=")
		name, err := url.QueryUnescape(escaped)
		if hasValue && err == nil && slices.Contains(sensitiveLogQueries, name) {
			parameters[i] = escaped + "=***"
		}
	}
	masked.RawQuery = strings.Join(parameters, "&")
	return &masked
}

// maskSecretFields hides the value of each field that holds a secret, in the
// JSON, form or multipart text of a message, or in an address it quotes.
func maskSecretFields(text string) string {
	text = secretParameter.ReplaceAllString(text, "${1}***")
	text = secretPart.ReplaceAllString(text, "${1}***${2}")
	var masked strings.Builder
	shown := 0
	for _, key := range secretKey.FindAllStringIndex(text, -1) {
		if key[0] < shown {
			continue // It lies in a value that is hidden already.
		}
		masked.WriteString(text[shown:key[1]])
		masked.WriteString(`"***"`)
		shown = key[1] + jsonValueLength(text[key[1]:])
	}
	masked.WriteString(text[shown:])
	return masked.String()
}

// jsonValueLength returns the length of the JSON value that text starts with. A
// value that cannot be read, such as one cut short, counts as all of text.
func jsonValueLength(text string) int {
	decoder := json.NewDecoder(strings.NewReader(text))
	var value json.RawMessage
	if err := decoder.Decode(&value); err != nil {
		return len(text)
	}
	return int(decoder.InputOffset())
}
