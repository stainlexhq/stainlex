// How the conformance driver starts the compiled CLI: a call's arguments as flags and standard input, and
// each call mode as a user reaches it from a shell.

package main

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"
)

type clientFlagEntry struct {
	Option string `json:"option"`
	Flag   string `json:"flag"`
}

type flagEntry struct {
	Argument    string `json:"argument"`
	Flag        string `json:"flag"`
	IsInBody    bool   `json:"isInBody"`
	IsWholeBody bool   `json:"isWholeBody"`
	IsFile      bool   `json:"isFile"`
}

type commandEntry struct {
	Target         string      `json:"target"`
	CommandPath    []string    `json:"commandPath"`
	Flags          []flagEntry `json:"flags"`
	BodyInput      string      `json:"bodyInput"`
	StreamArgument *string     `json:"streamArgument"`
}

type commandMap struct {
	ClientFlags []clientFlagEntry `json:"clientFlags"`
	Commands    []commandEntry    `json:"commands"`
}

// cliExit is how one run of the CLI ended.
type cliExit struct {
	code   int
	stdout string
	stderr string
}

// command prepares the CLI's command line for a call: the global flags, the command, then its flags. A body
// is piped as YAML, which JSON is; without one, standard input is an empty file.
func (s *session) command(call driverCall, entry commandEntry, globalFlags ...string) (*exec.Cmd, error) {
	clientFlags, err := s.clientFlags()
	if err != nil {
		return nil, err
	}
	flags, body, err := callArguments(call, entry)
	if err != nil {
		return nil, err
	}
	command := exec.Command(s.binary, slices.Concat(globalFlags, clientFlags, entry.CommandPath, flags)...)
	command.Env = append(os.Environ(), s.proxy.environment()...)
	if body != nil {
		command.Stdin = bytes.NewReader(body)
	}
	return command, nil
}

// clientFlags writes the scenario's client options as global flags.
func (s *session) clientFlags() ([]string, error) {
	flags := []string{}
	for _, name := range sortedKeys(s.input.ClientOptions) {
		value := flagText(s.input.ClientOptions[name])
		if name == "log_level" && value == "debug" {
			flags = append(flags, "--debug")
			continue
		}
		index := slices.IndexFunc(s.commands.ClientFlags, func(entry clientFlagEntry) bool { return entry.Option == name })
		if index < 0 {
			return nil, fmt.Errorf("the CLI has no flag for the client option %s", name)
		}
		flags = append(flags, s.commands.ClientFlags[index].Flag+"="+value)
	}
	return flags, nil
}

// callArguments writes a call's arguments as the command's flags, and its body as the text to pipe, or nil.
func callArguments(call driverCall, entry commandEntry) ([]string, []byte, error) {
	flags := []string{}
	fields := map[string]json.RawMessage{}
	var body []byte
	for _, name := range sortedKeys(call.Args) {
		value := call.Args[name]
		if entry.StreamArgument != nil && *entry.StreamArgument == name {
			if string(value) != "true" {
				return nil, nil, fmt.Errorf("the command always streams, so it cannot send %s as %s", name, value)
			}
			continue
		}
		index := slices.IndexFunc(entry.Flags, func(flag flagEntry) bool { return flag.Argument == name })
		if index < 0 {
			return nil, nil, fmt.Errorf("the CLI has no flag for the argument %s", name)
		}
		switch flag := entry.Flags[index]; {
		case !flag.IsInBody || flag.IsFile || entry.BodyInput != "stdin":
			flags = append(flags, flag.Flag+"="+argumentText(value, flag))
		case flag.IsWholeBody:
			body = value
		default:
			fields[name] = value
		}
	}
	if len(fields) == 0 {
		return flags, body, nil
	}
	if body != nil {
		return nil, nil, errors.New("a call gives both a whole body and fields of it")
	}
	body, err := json.Marshal(fields)
	return flags, body, err
}

// argumentText writes an argument as its flag takes it: a file by its path, with an `@` before it for a flag
// whose value is not always a file. The scenario's media type and source have no flag: a user names a file.
func argumentText(value json.RawMessage, flag flagEntry) string {
	var file struct {
		File *struct {
			Path string `json:"path"`
		} `json:"$file"`
	}
	if err := json.Unmarshal(value, &file); err != nil || file.File == nil {
		return flagText(value)
	}
	if flag.IsFile {
		return file.File.Path
	}
	return "@" + file.File.Path
}

// flagText writes a JSON value as a user types it: a text without its quotes, anything else as JSON.
func flagText(value json.RawMessage) string {
	var text string
	if string(value) != "null" && json.Unmarshal(value, &text) == nil {
		return text
	}
	return string(value)
}

// finish waits until the CLI ends.
func finish(command *exec.Cmd, stdout, stderr *bytes.Buffer) (cliExit, error) {
	err := command.Wait()
	var exitErr *exec.ExitError
	if err != nil && !errors.As(err, &exitErr) {
		return cliExit{}, err
	}
	return cliExit{code: command.ProcessState.ExitCode(), stdout: stdout.String(), stderr: stderr.String()}, nil
}

// start starts the CLI with its standard error, and its standard output unless that is piped, kept.
func start(command *exec.Cmd) (stdout, stderr *bytes.Buffer, err error) {
	stdout, stderr = &bytes.Buffer{}, &bytes.Buffer{}
	if command.Stdout == nil {
		command.Stdout = stdout
	}
	command.Stderr = stderr
	return stdout, stderr, command.Start()
}

// execute runs the CLI to its end.
func execute(command *exec.Cmd) (cliExit, error) {
	stdout, stderr, err := start(command)
	if err != nil {
		return cliExit{}, err
	}
	return finish(command, stdout, stderr)
}

// interrupt stops the CLI as Ctrl+C does. Windows has no signal to send to one process, so it is ended.
func interrupt(command *exec.Cmd) {
	if runtime.GOOS == "windows" {
		_ = command.Process.Kill()
		return
	}
	_ = command.Process.Signal(os.Interrupt)
}

// runDocument runs a command that prints one JSON document, or nothing. One that fails prints nothing on
// standard output.
func (s *session) runDocument(call driverCall, entry commandEntry, globalFlags ...string) (callOutcome, error) {
	command, err := s.command(call, entry, globalFlags...)
	if err != nil {
		return callOutcome{}, err
	}
	exit, err := execute(command)
	if err != nil {
		return callOutcome{}, err
	}
	outcome, isEnded, err := s.readExit(exit, command.Args)
	if err == nil && isEnded && exit.stdout != "" {
		return callOutcome{}, fmt.Errorf("the CLI failed, but wrote to standard output: %s", exit.stdout)
	}
	if err != nil || isEnded {
		return outcome, err
	}
	if outcome.Result, err = readDocument(exit.stdout); err != nil {
		return callOutcome{}, err
	}
	if call.Mode == "withResponse" {
		outcome.Response, err = readLoggedResponse(exit.stderr)
	}
	return outcome, err
}

// runLines runs a command that prints one item per line. With breakAfter, it stops reading after that many
// lines, as `head` does, and the CLI has to end by itself.
func (s *session) runLines(call driverCall, entry commandEntry) (callOutcome, error) {
	command, err := s.command(call, entry, "--format=jsonl")
	if err != nil {
		return callOutcome{}, err
	}
	if call.BreakAfter == 0 {
		exit, err := execute(command)
		if err != nil {
			return callOutcome{}, err
		}
		outcome, isEnded, err := s.readExit(exit, command.Args)
		if err != nil || isEnded {
			return outcome, err
		}
		outcome.Result, err = readLines(exit.stdout)
		return outcome, err
	}

	pipe, err := command.StdoutPipe()
	if err != nil {
		return callOutcome{}, err
	}
	stdout, stderr, err := start(command)
	if err != nil {
		return callOutcome{}, err
	}
	reader := bufio.NewReader(pipe)
	var lines strings.Builder
	for range call.BreakAfter {
		line, err := reader.ReadString('\n')
		lines.WriteString(line)
		if err != nil {
			break
		}
	}
	_ = pipe.Close()
	exit, err := finish(command, stdout, stderr)
	if err != nil {
		return callOutcome{}, err
	}
	// Outside Windows a program whose reader has gone is ended by SIGPIPE, as under a real `head`.
	if command.ProcessState.String() == "signal: broken pipe" {
		exit.code = 0
	}
	outcome, isEnded, err := s.readExit(exit, command.Args)
	if err != nil || isEnded {
		return outcome, err
	}
	outcome.Result, err = readLines(lines.String())
	return outcome, err
}

// runInterrupted interrupts the command after abortAfterMs. One that ended before is reported as it ended, and
// one that ends well after the interrupt has ignored it, which is a fault.
func (s *session) runInterrupted(call driverCall, entry commandEntry) (callOutcome, error) {
	command, err := s.command(call, entry, "--format=json")
	if err != nil {
		return callOutcome{}, err
	}
	stdout, stderr, err := start(command)
	if err != nil {
		return callOutcome{}, err
	}
	timer := time.AfterFunc(time.Duration(call.AbortAfterMs)*time.Millisecond, func() { interrupt(command) })
	exit, err := finish(command, stdout, stderr)
	if err != nil {
		return callOutcome{}, err
	}
	if !timer.Stop() {
		if exit.code == 0 {
			return callOutcome{}, errors.New("the CLI ignored the interrupt and ended with exit code 0")
		}
		return callOutcome{Error: &driverError{Kind: "abort", ClassName: command.ProcessState.String(), Message: "the command was interrupted"}}, nil
	}
	outcome, isEnded, err := s.readExit(exit, command.Args)
	if err != nil || isEnded {
		return outcome, err
	}
	outcome.Result, err = readDocument(exit.stdout)
	return outcome, err
}

// runDownload saves a file with --output. With readBytes it reads that much from standard output instead,
// and then interrupts the command.
func (s *session) runDownload(call driverCall, entry commandEntry) (callOutcome, error) {
	command, err := s.command(call, entry)
	if err != nil {
		return callOutcome{}, err
	}
	if call.ReadBytes > 0 {
		pipe, err := command.StdoutPipe()
		if err != nil {
			return callOutcome{}, err
		}
		stdout, stderr, err := start(command)
		if err != nil {
			return callOutcome{}, err
		}
		content, err := io.ReadAll(io.LimitReader(pipe, call.ReadBytes))
		interrupt(command)
		_, waitErr := finish(command, stdout, stderr)
		return describeDownload(content), errors.Join(err, waitErr)
	}
	path := filepath.Join(s.runDirectory, "download.bin")
	command.Args = append(command.Args, "--output="+path)
	exit, err := execute(command)
	if err != nil {
		return callOutcome{}, err
	}
	outcome, isEnded, err := s.readExit(exit, command.Args)
	if err != nil || isEnded {
		return outcome, err
	}
	content, err := os.ReadFile(path)
	return describeDownload(content), err
}

// describeDownload reports a file by its size and its SHA-256.
func describeDownload(content []byte) callOutcome {
	sum := sha256.Sum256(content)
	return callOutcome{Result: json.RawMessage(fmt.Sprintf(`{"bytesWritten":%d,"sha256":%q}`, len(content), hex.EncodeToString(sum[:])))}
}
