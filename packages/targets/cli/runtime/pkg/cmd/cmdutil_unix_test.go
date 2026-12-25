//go:build !windows

package cmd

import (
	"bufio"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// playRole starts this test binary in one of the roles of TestMain, and returns its output, line by line. It is
// killed when it is not done after 10 seconds.
func playRole(t *testing.T, role string, settings ...string) (*exec.Cmd, *bufio.Reader) {
	t.Helper()
	binary, err := os.Executable()
	require.NoError(t, err)
	command := exec.Command(binary)
	command.Env = append(append(os.Environ(), "CMDUTIL_TEST_ROLE="+role), settings...)
	command.Stderr = os.Stderr
	output, err := command.StdoutPipe()
	require.NoError(t, err)
	require.NoError(t, command.Start())
	timer := time.AfterFunc(10*time.Second, func() { _ = command.Process.Kill() })
	t.Cleanup(func() { timer.Stop() })
	return command, bufio.NewReader(output)
}

// expectDeathBy waits for a program, and expects a signal to have ended it.
func expectDeathBy(t *testing.T, command *exec.Cmd, want syscall.Signal) {
	t.Helper()
	_ = command.Wait()
	status, isUnix := command.ProcessState.Sys().(syscall.WaitStatus)
	require.True(t, isUnix)
	assert.True(t, status.Signaled() && status.Signal() == want, "got %v", command.ProcessState)
}

// TestCtrlCEndsAListOnceItsPagerIsGone presses Ctrl+C while the next page of a list does not come.
func TestCtrlCEndsAListOnceItsPagerIsGone(t *testing.T) {
	command, output := playRole(t, "stalled list", "PAGER=head -n 1", "TERM=")
	for line := ""; !strings.Contains(line, "stalled"); {
		var err error
		line, err = output.ReadString('\n')
		require.NoError(t, err)
	}
	isOver := make(chan bool)
	go func() {
		defer close(isOver)
		// The command may take a moment to see that the pager is gone, and the user presses it again.
		for command.Process.Signal(os.Interrupt) == nil {
			time.Sleep(50 * time.Millisecond)
		}
	}()
	expectDeathBy(t, command, syscall.SIGINT)
	<-isOver
}
