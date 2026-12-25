package main

import (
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

// TestStartsOnATerminalThatNeverAnswers reads what the program writes and answers none of it.
func TestStartsOnATerminalThatNeverAnswers(t *testing.T) {
	program := filepath.Join(t.TempDir(), "startup-probe")
	if output, err := exec.Command("go", "build", "-o", program, ".").CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, output)
	}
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
			outer, inner := openTerminal(t)
			command := exec.Command(program, test.args...)
			command.Stdin, command.Stdout, command.Stderr = inner, inner, inner
			command.Env = []string{"TERM=xterm-256color", "COLORTERM=truecolor", "PATH=" + os.Getenv("PATH")}
			command.SysProcAttr = &syscall.SysProcAttr{Setsid: true, Setctty: true}
			start := time.Now()
			if err := command.Start(); err != nil {
				t.Fatal(err)
			}
			timer := time.AfterFunc(limit, func() { _ = command.Process.Kill() })
			defer timer.Stop()
			inner.Close()
			if _, err := outer.WriteString(test.keys); err != nil {
				t.Fatal(err)
			}
			var written strings.Builder
			buffer := make([]byte, 4096)
			for {
				count, err := outer.Read(buffer)
				written.Write(buffer[:count])
				if err != nil {
					break // The program has closed the terminal.
				}
			}
			if err := command.Wait(); err != nil {
				t.Errorf("after %v: %v", time.Since(start), err)
			}

			// The keys typed before the program reads them are echoed first.
			output, isWhole := strings.CutPrefix(strings.TrimPrefix(written.String(), test.keys), "main\r\n")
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
