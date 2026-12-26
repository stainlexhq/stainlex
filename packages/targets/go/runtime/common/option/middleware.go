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

// WithDebugLog writes each request and response, headers and body, to the
// logger, or to the default logger when logger is nil. The values of
// sensitive headers, query parameters and body fields are hidden. So is a body
// field that shares its name with a query parameter the API takes a key in.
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
// each value of a sensitive header reads "***", one per original value, and the
// secrets that any other value quotes are hidden. Keys are matched as stored, in
// their canonical form.
func maskSensitiveHeaders(headers http.Header) http.Header {
	sensitive := make(map[string]bool, len(sensitiveLogHeaders))
	for _, name := range sensitiveLogHeaders {
		sensitive[http.CanonicalHeaderKey(name)] = true
	}
	masked := make(http.Header, len(headers))
	for key, values := range headers {
		if !sensitive[key] && !secretHeader.MatchString(key) {
			shown := make([]string, len(values))
			for i, value := range values {
				shown[i] = maskSecretFields(value)
			}
			masked[key] = shown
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
// JSON, form or multipart text of a message, or in an address or an Authorization
// header it quotes.
func maskSecretFields(text string) string {
	text = userInfo.ReplaceAllString(text, "://")
	text = authorizationLine.ReplaceAllString(text, "${1}***")
	text = hideValues(text, parameterStart, "***", func(name, rest string) int {
		if unescaped, err := url.QueryUnescape(name); err == nil {
			name = unescaped
		}
		if !isSecretName(name) {
			return -1
		}
		return lengthUntil(strings.IndexAny(rest, "&\"\\ \t\r\n\f"), rest)
	})
	text = hideValues(text, partStart, "***", func(name, rest string) int {
		if !isSecretName(name) {
			return -1
		}
		return lengthUntil(strings.Index(rest, "\r\n--"), rest)
	})
	lists := map[int]bool{}
	return hideValues(text, fieldStart, `"***"`, func(name, rest string) int {
		if !isSecretName(name) || authorizationName.MatchString(name) && !startsWithText(text, len(text)-len(rest), lists) {
			return -1
		}
		return jsonValueLength(rest)
	})
}

// isSecretName tells whether a field holds a secret, in any API or in this one. A
// nested field of a form counts by its last part too.
func isSecretName(name string) bool {
	last := strings.TrimRight(name, "]")
	last = last[strings.LastIndexAny(last, "[.")+1:]
	return secretName.MatchString(name) || authorizationName.MatchString(name) ||
		slices.ContainsFunc(sensitiveLogQueries, func(own string) bool {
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
