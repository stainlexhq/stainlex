// How the conformance driver reads what the CLI printed: its results, its errors and its debug log.

package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

var (
	// statusLine is the first line of an API error: the request, then the status.
	statusLine = regexp.MustCompile(`(?m)^[A-Z]+ ".*": (\d{3})\b.*$`)
	// transportError starts the error of a request that got no answer, as Go's HTTP client writes it.
	transportError = regexp.MustCompile(`(?m)^[A-Z][a-z]+ ".*": `)
	// timeoutText is what Go says when a time limit ran out.
	timeoutText = regexp.MustCompile(`context deadline exceeded|Client\.Timeout`)
	// loggedResponse starts a response in the CLI's debug log.
	loggedResponse = regexp.MustCompile(`(?m)Response:\n(HTTP/)`)
)

// readExit keeps the debug log when the scenario asks for logs, and tells whether the call ended in an
// error. A CLI that crashes, or talks on standard error while it succeeds, is a fault.
func (s *session) readExit(exit cliExit, args []string) (callOutcome, bool, error) {
	if s.input.CaptureLogs {
		s.report.Logs = append(s.report.Logs, strings.Split(exit.stderr, "\n")...)
	}
	isDebug := strings.Contains(strings.Join(args, "\x00")+"\x00", "\x00--debug\x00")
	switch {
	case strings.Contains(exit.stderr, "x509: "):
		return callOutcome{}, false, fmt.Errorf("the CLI does not trust the driver's certificate: outside Linux, SSL_CERT_FILE needs Go 1.27 or later: %s", exit.stderr)
	case exit.code == 0 && exit.stderr != "" && !isDebug:
		return callOutcome{}, false, fmt.Errorf("the CLI succeeded, but wrote to standard error: %s", exit.stderr)
	case exit.code == 0:
		return callOutcome{}, false, nil
	case exit.code != 1 || strings.TrimSpace(exit.stderr) == "":
		return callOutcome{}, false, fmt.Errorf("the CLI ended with exit code %d: %s", exit.code, exit.stderr)
	}
	return callOutcome{Error: readError(exit)}, true, nil
}

// readError classifies the error the CLI printed. It has one form for every API error, so its class is
// always `api`; no form of it names the request.
func readError(exit cliExit) *driverError {
	failure := &driverError{Kind: "client", ClassName: fmt.Sprintf("exit code %d", exit.code), Message: strings.TrimRight(exit.stderr, "\r\n")}
	if match := statusLine.FindStringSubmatchIndex(exit.stderr); match != nil {
		status, _ := strconv.Atoi(exit.stderr[match[2]:match[3]])
		errorClass := "api"
		failure.Kind, failure.Status, failure.ErrorClass = "status", &status, &errorClass
		failure.Message = failure.Message[match[0]:]
		return failure
	}
	switch {
	case timeoutText.MatchString(exit.stderr):
		failure.Kind = "timeout"
	case transportError.MatchString(exit.stderr):
		failure.Kind = "connection"
	}
	return failure
}

// readDocument reads the one JSON document a command printed; nothing printed is null.
func readDocument(stdout string) (json.RawMessage, error) {
	text := strings.TrimSpace(stdout)
	if text == "" {
		return json.RawMessage("null"), nil
	}
	if !json.Valid([]byte(text)) {
		return nil, fmt.Errorf("standard output is not one JSON document: %s", text)
	}
	return json.RawMessage(text), nil
}

// readLines reads a JSON document from each line.
func readLines(stdout string) (json.RawMessage, error) {
	items := []json.RawMessage{}
	for line := range strings.Lines(stdout) {
		text := strings.TrimRight(line, "\r\n")
		if !json.Valid([]byte(text)) {
			return nil, fmt.Errorf("a line of standard output is not JSON: %q", text)
		}
		items = append(items, json.RawMessage(text))
	}
	return json.Marshal(items)
}

// readLoggedResponse reads the status and headers of the last response in the debug log, each header's
// values joined by ", " under its lower-cased name.
func readLoggedResponse(stderr string) (*driverResponse, error) {
	matches := loggedResponse.FindAllStringSubmatchIndex(stderr, -1)
	if len(matches) == 0 {
		return nil, fmt.Errorf("the debug log has no response: %s", stderr)
	}
	// The head's own lines end in CR LF, and the log's next line in LF alone.
	var head strings.Builder
	for line := range strings.Lines(stderr[matches[len(matches)-1][2]:]) {
		if !strings.HasSuffix(line, "\r\n") {
			break
		}
		head.WriteString(line)
	}
	response, err := http.ReadResponse(bufio.NewReader(strings.NewReader(head.String()+"\r\n")), nil)
	if err != nil {
		return nil, fmt.Errorf("the logged response cannot be read: %w", err)
	}
	headers := map[string]string{}
	for name, values := range response.Header {
		headers[strings.ToLower(name)] = strings.Join(values, ", ")
	}
	return &driverResponse{Status: response.StatusCode, Headers: headers}, nil
}
