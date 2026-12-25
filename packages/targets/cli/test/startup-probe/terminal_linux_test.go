package main

import (
	"fmt"
	"os"
	"os/exec"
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

// session is a program running on a terminal of its own.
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

// startProgram starts a program on a terminal, its output in a file when one is given, with more variables than
// a terminal's own.
func startProgram(t *testing.T, path string, environment []string, stdout *os.File, args ...string) *session {
	t.Helper()
	outer, inner := openTerminal(t)
	s := &session{t: t, outer: outer, inner: inner, chunks: make(chan string, 1000), ended: make(chan error, 1)}
	s.modes = s.readModes()
	s.command = exec.Command(path, args...)
	s.command.Stdin, s.command.Stdout, s.command.Stderr = inner, inner, inner
	if stdout != nil {
		s.command.Stdout = stdout
	}
	s.command.Env = append([]string{"TERM=xterm-256color", "COLORTERM=truecolor", "PATH=" + os.Getenv("PATH")}, environment...)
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

// expectNoQuestion fails the test when a program asked the terminal something: its colours, the cursor's place, or
// what kind of terminal it is.
func expectNoQuestion(t *testing.T, output string) {
	t.Helper()
	for _, question := range []string{"\x1b]", "\x1bP", "\x1b[6n", "\x1b[c", "\x1b[0c", "\x1b[>", "\x1b[?u", "$p"} {
		if strings.Contains(output, question) {
			t.Errorf("the terminal is asked %q in %q", question, output)
		}
	}
}
