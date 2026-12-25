// The stainlex conformance driver for a generated CLI (F30; M8 task 728). It reads one scenario's
// input from the file named by its first argument, runs each call through the built CLI as a
// subprocess, and writes the report to the file named by its second. The command map it follows is
// embedded, and origin.go, written for each SDK, names the origin the CLI requests by default.
//
// It runs `await` calls with string arguments only (M10 task 818 writes the rest); anything else is a fault, never
// skipped silently.

package main

import (
	_ "embed"

	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
)

//go:embed cli-command-map.json
var commandMapJSON []byte

type flagEntry struct {
	Argument string `json:"argument"`
	Flag     string `json:"flag"`
}

type commandEntry struct {
	Target      string      `json:"target"`
	CommandPath []string    `json:"commandPath"`
	Flags       []flagEntry `json:"flags"`
}

type commandMap struct {
	Commands []commandEntry `json:"commands"`
}

type driverInput struct {
	ServerOrigin  string                     `json:"serverOrigin"`
	ClientOptions map[string]json.RawMessage `json:"clientOptions"`
	Calls         []driverCall               `json:"calls"`
}

type driverCall struct {
	Target string                     `json:"target"`
	Args   map[string]json.RawMessage `json:"args"`
	Mode   string                     `json:"mode"`
}

type callOutcome struct {
	Result json.RawMessage `json:"result,omitempty"`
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
	var commands commandMap
	if err := json.Unmarshal(commandMapJSON, &commands); err != nil {
		return nil, err
	}
	executable, err := os.Executable()
	if err != nil {
		return nil, err
	}
	cli := filepath.Join(filepath.Dir(executable), "cli")
	if runtime.GOOS == "windows" {
		cli += ".exe"
	}
	report := &driverReport{Outcomes: []callOutcome{}, RequestedOrigins: []string{}, RefusedOrigins: []string{}, Faults: []string{}, Logs: []string{}}
	for index, call := range input.Calls {
		outcome, err := runCall(cli, commands, input, call)
		if err != nil {
			report.Faults = append(report.Faults, fmt.Sprintf("call %d: %s", index, err))
		}
		report.Outcomes = append(report.Outcomes, outcome)
		if !slices.Contains(report.RequestedOrigins, defaultOrigin) {
			report.RequestedOrigins = append(report.RequestedOrigins, defaultOrigin)
		}
	}
	return report, nil
}

// runCall runs one call through the CLI: the base URL of the scripted server and the string client
// options as global flags, the command the map names for its target, then the arguments as flags.
func runCall(cli string, commands commandMap, input driverInput, call driverCall) (callOutcome, error) {
	if call.Mode != "await" {
		return callOutcome{}, fmt.Errorf("the CLI driver runs await calls only, not %s", call.Mode)
	}
	index := slices.IndexFunc(commands.Commands, func(entry commandEntry) bool { return entry.Target == call.Target })
	if index < 0 {
		return callOutcome{}, fmt.Errorf("the command map has no command for %s", call.Target)
	}
	entry := commands.Commands[index]
	args := []string{"--base-url", input.ServerOrigin, "--format", "json"}
	for _, name := range sortedKeys(input.ClientOptions) {
		var value string
		if err := json.Unmarshal(input.ClientOptions[name], &value); err != nil {
			return callOutcome{}, fmt.Errorf("client option %s is not a string", name)
		}
		args = append(args, "--"+strings.ReplaceAll(name, "_", "-"), value)
	}
	args = append(args, entry.CommandPath...)
	for _, name := range sortedKeys(call.Args) {
		index := slices.IndexFunc(entry.Flags, func(flag flagEntry) bool { return flag.Argument == name })
		if index < 0 {
			return callOutcome{}, fmt.Errorf("the command map has no flag for argument %s", name)
		}
		var value string
		if err := json.Unmarshal(call.Args[name], &value); err != nil {
			return callOutcome{}, fmt.Errorf("argument %s is not a string", name)
		}
		args = append(args, entry.Flags[index].Flag, value)
	}
	var stdout, stderr bytes.Buffer
	command := exec.Command(cli, args...)
	command.Stdout = &stdout
	command.Stderr = &stderr
	if err := command.Run(); err != nil {
		return callOutcome{}, fmt.Errorf("the CLI failed: %s: %s", err, strings.TrimSpace(stderr.String()))
	}
	return callOutcome{Result: json.RawMessage(bytes.TrimSpace(stdout.Bytes()))}, nil
}

func sortedKeys(values map[string]json.RawMessage) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	return keys
}
