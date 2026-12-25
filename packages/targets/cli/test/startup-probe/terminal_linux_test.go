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

// runOnTerminal runs a program on a terminal that answers nothing, types keys, and returns all that was written.
// It fails the test when the program takes longer than limit, or asks the terminal a question.
func runOnTerminal(t *testing.T, program string, args []string, keys string, environment ...string) string {
	t.Helper()
	outer, inner := openTerminal(t)
	command := exec.Command(program, args...)
	command.Stdin, command.Stdout, command.Stderr = inner, inner, inner
	command.Env = append([]string{"TERM=xterm-256color", "COLORTERM=truecolor", "PATH=" + os.Getenv("PATH")}, environment...)
	command.SysProcAttr = &syscall.SysProcAttr{Setsid: true, Setctty: true}
	start := time.Now()
	if err := command.Start(); err != nil {
		t.Fatal(err)
	}
	timer := time.AfterFunc(limit, func() { _ = command.Process.Kill() })
	defer timer.Stop()
	inner.Close()
	if _, err := outer.WriteString(keys); err != nil {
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
	output := written.String()
	// Questions a program can ask: colours, the cursor's place, and what kind of terminal it is.
	for _, question := range []string{"\x1b]", "\x1bP", "\x1b[6n", "\x1b[c", "\x1b[0c", "\x1b[>", "\x1b[?u", "$p"} {
		if strings.Contains(output, question) {
			t.Errorf("the terminal is asked %q in %q", question, output)
		}
	}
	// The keys typed before the program reads them are echoed first.
	return strings.TrimPrefix(output, keys)
}
