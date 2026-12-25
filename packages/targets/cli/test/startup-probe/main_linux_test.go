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
	"time"

	"golang.org/x/sys/unix"
)

// limit is how long the program may take. Libraries that question a terminal wait 5 seconds for the answer.
const limit = 3 * time.Second

// openTerminal opens a pseudo-terminal and returns the side a user's terminal has, and the program's.
func openTerminal(t *testing.T) (*os.File, *os.File) {
	t.Helper()
	outer, err := os.OpenFile("/dev/ptmx", os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { outer.Close() })
	number, err := unix.IoctlGetInt(int(outer.Fd()), unix.TIOCGPTN)
	if err != nil {
		t.Fatal(err)
	}
	if err := unix.IoctlSetPointerInt(int(outer.Fd()), unix.TIOCSPTLCK, 0); err != nil {
		t.Fatal(err)
	}
	if err := unix.IoctlSetWinsize(int(outer.Fd()), unix.TIOCSWINSZ, &unix.Winsize{Row: 10, Col: 80}); err != nil {
		t.Fatal(err)
	}
	inner, err := os.OpenFile(fmt.Sprintf("/dev/pts/%d", number), os.O_RDWR|syscall.O_NOCTTY, 0)
	if err != nil {
		t.Fatal(err)
	}
	return outer, inner
}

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

// session is the probe running on a terminal of its own.
type session struct {
	t       *testing.T
	command *exec.Cmd
	outer   *os.File
	inner   *os.File
	modes   unix.Termios // those of the terminal before the start
	chunks  chan string  // what the program writes
	written string       // what of it was read so far
	ended   chan error
}

// startOnTerminal starts the probe on a terminal, its output in a file when one is given.
func startOnTerminal(t *testing.T, stdout *os.File, args ...string) *session {
	t.Helper()
	outer, inner := openTerminal(t)
	s := &session{t: t, outer: outer, inner: inner, chunks: make(chan string, 1000), ended: make(chan error, 1)}
	s.modes = s.readModes()
	s.command = exec.Command(program, args...)
	s.command.Stdin, s.command.Stdout, s.command.Stderr = inner, inner, inner
	if stdout != nil {
		s.command.Stdout = stdout
	}
	s.command.Env = []string{"TERM=xterm-256color", "COLORTERM=truecolor", "PATH=" + os.Getenv("PATH")}
	s.command.SysProcAttr = &syscall.SysProcAttr{Setsid: true, Setctty: true}
	if err := s.command.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.command.Process.Kill() })
	go func() { s.ended <- s.command.Wait() }()
	go func() {
		defer close(s.chunks)
		buffer := make([]byte, 4096)
		for {
			count, err := outer.Read(buffer)
			if err != nil {
				return // Nothing has the terminal open any more.
			}
			s.chunks <- string(buffer[:count])
		}
	}()
	return s
}

// readModes returns the terminal's modes, such as whether it echoes what is typed.
func (s *session) readModes() unix.Termios {
	s.t.Helper()
	modes, err := unix.IoctlGetTermios(int(s.inner.Fd()), unix.TCGETS)
	if err != nil {
		s.t.Fatal(err)
	}
	return *modes
}

// press types keys.
func (s *session) press(keys string) {
	s.t.Helper()
	if _, err := s.outer.WriteString(keys); err != nil {
		s.t.Fatal(err)
	}
}

// waitFor reads what the program writes until a text is in it.
func (s *session) waitFor(text string) {
	s.t.Helper()
	timeout := time.After(limit)
	for !strings.Contains(s.written, text) {
		select {
		case chunk := <-s.chunks:
			s.written += chunk
		case <-timeout:
			s.t.Fatalf("no %q in %q", text, s.written)
		}
	}
}

// finish waits for the program's end, expects the terminal's modes to be those from before the start, and
// returns how the program ended.
func (s *session) finish() error {
	s.t.Helper()
	var err error
	select {
	case err = <-s.ended:
	case <-time.After(limit):
		s.t.Errorf("still running after %v", limit)
		_ = s.command.Process.Kill()
		err = <-s.ended
	}
	if modes := s.readModes(); modes != s.modes {
		s.t.Errorf("the terminal's modes were %+v, and are %+v", s.modes, modes)
	}
	s.inner.Close()
	for chunk := range s.chunks {
		s.written += chunk
	}
	return err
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
			// Questions a program can ask: colours, the cursor's place, and what kind of terminal it is.
			for _, question := range []string{"\x1b]", "\x1bP", "\x1b[6n", "\x1b[c", "\x1b[0c", "\x1b[>", "\x1b[?u", "$p"} {
				if strings.Contains(output, question) {
					t.Errorf("the terminal is asked %q in %q", question, output)
				}
			}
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
