// The stainlex conformance driver for a generated CLI (F30; M10 task 818). It reads one scenario's input
// from the file named by its first argument, runs each call through the compiled CLI as a user does, and
// writes the report to the file named by its second. It knows the CLI only from the outside: its
// arguments, standard input, environment, exit code, standard output and standard error.
//
// This file and its helpers are the same for every CLI: command.go starts the CLI, proxy.go carries its
// requests to the scripted server, and support.go reads what it printed. The command map is embedded.

package main

import (
	_ "embed"

	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"
)

//go:embed cli-command-map.json
var commandMapJSON []byte

// The keys of the input the driver reads; any other is a fault, never silently ignored.
var inputKeys = []string{"serverOrigin", "fixtureHostSuffix", "clientOptions", "calls", "captureLogs"}

// The keys of a call the driver reads; any other is a fault.
var callKeys = []string{"target", "args", "requestOptions", "mode", "abortAfterMs", "waitMs", "readBytes", "breakAfter"}

type driverInput struct {
	ServerOrigin      string                     `json:"serverOrigin"`
	FixtureHostSuffix string                     `json:"fixtureHostSuffix"`
	ClientOptions     map[string]json.RawMessage `json:"clientOptions"`
	Calls             []json.RawMessage          `json:"calls"`
	CaptureLogs       bool                       `json:"captureLogs"`
}

type driverCall struct {
	Target         string                     `json:"target"`
	Args           map[string]json.RawMessage `json:"args"`
	RequestOptions map[string]json.RawMessage `json:"requestOptions"`
	Mode           string                     `json:"mode"`
	AbortAfterMs   int64                      `json:"abortAfterMs"`
	WaitMs         int64                      `json:"waitMs"`
	ReadBytes      int64                      `json:"readBytes"`
	BreakAfter     int                        `json:"breakAfter"`
}

type driverError struct {
	Kind       string  `json:"kind"`
	ClassName  string  `json:"className"`
	Message    string  `json:"message"`
	Status     *int    `json:"status"`
	RequestID  *string `json:"requestID"`
	ErrorClass *string `json:"errorClass"`
}

type driverResponse struct {
	Status  int               `json:"status"`
	Headers map[string]string `json:"headers"`
}

type callOutcome struct {
	Result   json.RawMessage `json:"result,omitempty"`
	Error    *driverError    `json:"error,omitempty"`
	Response *driverResponse `json:"response,omitempty"`
	Missing  bool            `json:"missing,omitempty"`
}

type driverReport struct {
	Outcomes         []callOutcome `json:"outcomes"`
	RequestedOrigins []string      `json:"requestedOrigins"`
	RefusedOrigins   []string      `json:"refusedOrigins"`
	Faults           []string      `json:"faults"`
	Logs             []string      `json:"logs"`
}

func main() {
	if len(os.Args) != 3 {
		fmt.Fprintln(os.Stderr, "usage: driver <input.json> <report.json>")
		os.Exit(2)
	}
	report, err := run(os.Args[1])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	text, err := json.Marshal(report)
	if err == nil {
		err = os.WriteFile(os.Args[2], text, 0o644)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(inputPath string) (*driverReport, error) {
	text, err := os.ReadFile(inputPath)
	if err != nil {
		return nil, err
	}
	var input driverInput
	if err := json.Unmarshal(text, &input); err != nil {
		return nil, err
	}
	report := &driverReport{Outcomes: []callOutcome{}, RequestedOrigins: []string{}, RefusedOrigins: []string{}, Faults: unknownKeys("input", text, inputKeys), Logs: []string{}}
	session, err := newSession(input, filepath.Dir(inputPath), report)
	if err != nil {
		return nil, err
	}
	for index, rawCall := range input.Calls {
		outcome, err := session.runCall(rawCall)
		if err != nil {
			report.Faults = append(report.Faults, fmt.Sprintf("call %d: %s", index, err))
		}
		report.Outcomes = append(report.Outcomes, outcome)
	}
	session.proxy.close()
	return report, nil
}

// session is what the calls of one scenario share.
type session struct {
	binary       string // the compiled CLI
	commands     commandMap
	input        driverInput
	runDirectory string
	proxy        *originProxy
	report       *driverReport
}

// newSession finds the CLI beside the driver, and starts the proxy its requests go through.
func newSession(input driverInput, runDirectory string, report *driverReport) (*session, error) {
	var commands commandMap
	if err := json.Unmarshal(commandMapJSON, &commands); err != nil {
		return nil, err
	}
	executable, err := os.Executable()
	if err != nil {
		return nil, err
	}
	binary := filepath.Join(filepath.Dir(executable), "cli")
	if runtime.GOOS == "windows" {
		binary += ".exe"
	}
	proxy, err := startProxy(input, runDirectory, report)
	if err != nil {
		return nil, err
	}
	return &session{binary: binary, commands: commands, input: input, runDirectory: runDirectory, proxy: proxy, report: report}, nil
}

// runCall runs one call. An error is a fault of the driver or of the CLI, never a way for a call to end.
func (s *session) runCall(rawCall json.RawMessage) (callOutcome, error) {
	var call driverCall
	if err := json.Unmarshal(rawCall, &call); err != nil {
		return callOutcome{}, err
	}
	if keys := unknownKeys("call", rawCall, callKeys); len(keys) > 0 {
		return callOutcome{}, errors.New(strings.Join(keys, "; "))
	}
	index := slices.IndexFunc(s.commands.Commands, func(entry commandEntry) bool { return entry.Target == call.Target })
	if index < 0 {
		return callOutcome{Missing: true}, nil
	}
	for _, name := range sortedKeys(call.RequestOptions) {
		return callOutcome{}, fmt.Errorf("the CLI has no flag for the request option %s", name)
	}
	time.Sleep(time.Duration(call.WaitMs) * time.Millisecond)
	return s.runMode(call, s.commands.Commands[index])
}

// runMode makes the call as its mode says, with the format and flags a user would choose for it.
func (s *session) runMode(call driverCall, entry commandEntry) (callOutcome, error) {
	switch call.Mode {
	case "await":
		return s.runDocument(call, entry, "--format=json")
	case "withResponse":
		return s.runDocument(call, entry, "--format=json", "--debug")
	case "iterateAll", "consumeStream":
		return s.runLines(call, entry)
	case "abortAfterMs":
		return s.runInterrupted(call, entry)
	case "downloadToFile":
		return s.runDownload(call, entry)
	default:
		return callOutcome{}, fmt.Errorf("the CLI driver does not run the %s mode", call.Mode)
	}
}

func unknownKeys(subject string, text []byte, known []string) []string {
	var keys map[string]json.RawMessage
	if err := json.Unmarshal(text, &keys); err != nil {
		return []string{subject + ": " + err.Error()}
	}
	faults := []string{}
	for _, name := range sortedKeys(keys) {
		if !slices.Contains(known, name) {
			faults = append(faults, subject+": the CLI driver does not support "+name)
		}
	}
	return faults
}

func sortedKeys[V any](values map[string]V) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	return keys
}
