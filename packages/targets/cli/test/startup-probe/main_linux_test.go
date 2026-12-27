package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"

	"golang.org/x/sys/unix"
)

// program is the probe, built once for every test.
var program string

func TestMain(m *testing.M) {
	folder, err := os.MkdirTemp("", "startup-probe-")
	if err != nil {
		panic(err)
	}
	program = filepath.Join(folder, "startup-probe")
	if output, err := exec.Command("go", "build", "-o", program, ".").CombinedOutput(); err != nil {
		panic(fmt.Sprintf("%v: %s", err, output))
	}
	code := m.Run()
	_ = os.RemoveAll(folder)
	os.Exit(code)
}

// startOnTerminal starts the probe on a terminal, its output in a file when one is given.
func startOnTerminal(t *testing.T, stdout *os.File, args ...string) *session {
	t.Helper()
	return startProgram(t, program, nil, stdout, args...)
}

// TestStartsOnATerminalThatNeverAnswers reads what the program writes and answers none of it.
func TestStartsOnATerminalThatNeverAnswers(t *testing.T) {
	tests := map[string]struct {
		args []string
		want string // a part of what is written after the first line, or empty when nothing is
		keys string // what the user types
	}{
		"a command":    {[]string{"show", "json"}, `"id"`, ""},
		"a completion": {[]string{"__complete", "sh"}, "words\r\nshow\t\r\n", ""},
		"a man page":   {[]string{"@manpages"}, "", ""},
		"the explorer": {[]string{"show", "explore"}, "\x1b[?1049l", "q"},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			running := startOnTerminal(t, nil, test.args...)
			running.press(test.keys)
			if err := running.finish(); err != nil {
				t.Error(err)
			}

			// The keys typed before the program reads them are echoed first.
			output, isWhole := strings.CutPrefix(strings.TrimPrefix(running.written, test.keys), "main\r\n")
			if !isWhole {
				t.Errorf("something wrote before main: %q", output)
			}
			if !strings.Contains(output, test.want) || test.want == "" && output != "" {
				t.Errorf("got %q, want %q", output, test.want)
			}
			expectNoQuestion(t, output)
		})
	}
}

// TestAnErrorIsNotExploredInAFile shows an error in the explorer while the output goes to a file.
func TestAnErrorIsNotExploredInAFile(t *testing.T) {
	file, err := os.Create(filepath.Join(t.TempDir(), "out.json"))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	running := startOnTerminal(t, file, "show-error", "explore")
	if err := running.finish(); err != nil {
		t.Error(err)
	}
	if !strings.Contains(running.written, "printed as JSON") || !strings.Contains(running.written, `"id"`) {
		t.Errorf("the terminal shows %q", running.written)
	}
	saved, err := os.ReadFile(file.Name())
	if err != nil || string(saved) != "main\n" {
		t.Errorf("got %v, and %q in the file", err, saved)
	}
}

// TestAPanicLeavesTheTerminalAsItWas has the reading of a list panic while the explorer is open.
func TestAPanicLeavesTheTerminalAsItWas(t *testing.T) {
	running := startOnTerminal(t, nil, "list")
	if err := running.finish(); err == nil {
		t.Error("a panic must end the program with an error")
	}
	_, after, isClosed := strings.Cut(running.written, "\x1b[?1049l")
	if !isClosed || !strings.Contains(after, "panic: a broken page") {
		t.Errorf("the terminal shows %q", running.written)
	}
}

// TestASignalEndsTheExplorerWithAnError ends the explorer from outside.
func TestASignalEndsTheExplorerWithAnError(t *testing.T) {
	for _, ending := range []syscall.Signal{syscall.SIGTERM, syscall.SIGHUP} {
		t.Run(ending.String(), func(t *testing.T) {
			running := startOnTerminal(t, nil, "show", "explore")
			running.waitFor("quit")
			if err := running.command.Process.Signal(ending); err != nil {
				t.Fatal(err)
			}
			var exit *exec.ExitError
			if err := running.finish(); !errors.As(err, &exit) || exit.ExitCode() != 1 {
				t.Errorf("got %v", err)
			}
			if _, after, _ := strings.Cut(running.written, "\x1b[?1049l"); !strings.Contains(after, "ended by a signal") {
				t.Errorf("the terminal shows %q", running.written)
			}
		})
	}
}

// TestTheExplorerGoesOnAfterAStop stops the explorer from outside. The shell then uses the terminal, and goes on with
// the explorer.
func TestTheExplorerGoesOnAfterAStop(t *testing.T) {
	running := startOnTerminal(t, nil, "show", "explore")
	running.waitFor("quit")
	open := running.readModes()
	send := func(signal syscall.Signal) {
		t.Helper()
		if err := running.command.Process.Signal(signal); err != nil {
			t.Fatal(err)
		}
	}
	send(syscall.SIGSTOP)
	if err := unix.IoctlSetTermios(int(running.inner.Fd()), unix.TCSETS, &running.modes); err != nil {
		t.Fatal(err)
	}
	running.written = ""
	send(syscall.SIGCONT)
	running.waitFor("\x1b[?1049h")
	running.waitFor("quit")
	if modes := running.readModes(); modes != open {
		t.Errorf("the terminal's modes were %+v, and are %+v", open, modes)
	}
	running.press("q")
	if err := running.finish(); err != nil {
		t.Error(err)
	}
}
