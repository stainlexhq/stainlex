//go:build !windows

package cmd

import (
	"bufio"
	"os"
	"os/exec"
	"path/filepath"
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
	command.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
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

// waitForStall reads a program's output until it says that it waits.
func waitForStall(t *testing.T, output *bufio.Reader) {
	t.Helper()
	for line := ""; !strings.Contains(line, "stalled"); {
		var err error
		line, err = output.ReadString('\n')
		require.NoError(t, err)
	}
}

// TestCtrlCEndsAListOnceItsPagerIsGone presses Ctrl+C while the next page of a list does not come.
func TestCtrlCEndsAListOnceItsPagerIsGone(t *testing.T) {
	command, output := playRole(t, "stalled list", "PAGER=head -n 1", "TERM=")
	waitForStall(t, output)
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

// TestLeavingThePagerWithCtrlCIsNoFailure presses Ctrl+C in a pager that ends by it, after the whole list has come.
func TestLeavingThePagerWithCtrlCIsNoFailure(t *testing.T) {
	command, output := playRole(t, "stalled list", "PAGER=sleep 20", "TERM=", "CMDUTIL_TEST_ENDS=1")
	waitForStall(t, output)
	// The terminal sends Ctrl+C to the command and its pager.
	require.NoError(t, syscall.Kill(-command.Process.Pid, syscall.SIGINT))
	assert.NoError(t, command.Wait())
}

// expectFile compares a file's text and mode, and expects no other files beside it than those named.
func expectFile(t *testing.T, path string, text string, mode os.FileMode, others ...string) {
	t.Helper()
	saved, err := os.ReadFile(path)
	require.NoError(t, err)
	assert.Equal(t, text, string(saved))
	info, err := os.Stat(path)
	require.NoError(t, err)
	assert.Equal(t, mode, info.Mode().Perm())
	entries, err := os.ReadDir(filepath.Dir(path))
	require.NoError(t, err)
	assert.Len(t, entries, 1+len(others))
}

func TestASignalRemovesAnUnfinishedDownload(t *testing.T) {
	for _, ending := range []syscall.Signal{syscall.SIGINT, syscall.SIGTERM, syscall.SIGHUP} {
		path := filepath.Join(t.TempDir(), "x.pdf")
		require.NoError(t, os.WriteFile(path, []byte("good"), 0o640))
		command, output := playRole(t, "stalled download", "CMDUTIL_TEST_FILE="+path)
		waitForStall(t, output)
		parts, err := filepath.Glob(filepath.Join(filepath.Dir(path), ".download-*"))
		require.NoError(t, err)
		require.Len(t, parts, 1)
		info, err := os.Stat(parts[0])
		require.NoError(t, err)
		assert.Equal(t, os.FileMode(0o600), info.Mode().Perm(), "others cannot read it yet")
		require.NoError(t, command.Process.Signal(ending))
		expectDeathBy(t, command, ending)
		expectFile(t, path, "good", 0o640)
	}
}

func TestADownloadKeepsWhatTheFileIs(t *testing.T) {
	previous := syscall.Umask(0o027)
	defer syscall.Umask(previous)
	folder := t.TempDir()
	path := filepath.Join(folder, "file")
	save := func(path string) error { return saveBody(strings.NewReader("new"), path) }
	require.NoError(t, save(path))
	expectFile(t, path, "new", 0o640)

	require.NoError(t, os.WriteFile(path, []byte("old"), 0o600))
	require.NoError(t, os.Chmod(path, 0o604))
	require.NoError(t, save(path))
	expectFile(t, path, "new", 0o604)

	// A link to a link, through a folder that is a link itself.
	require.NoError(t, os.Mkdir(filepath.Join(folder, "deep"), 0o700))
	require.NoError(t, os.Mkdir(filepath.Join(folder, "deep", "er"), 0o700))
	require.NoError(t, os.Symlink(filepath.Join("deep", "er"), filepath.Join(folder, "short")))
	require.NoError(t, os.Symlink(filepath.Join("..", "last"), filepath.Join(folder, "deep", "er", "first")))
	require.NoError(t, os.Symlink("target", filepath.Join(folder, "deep", "last")))
	for _, text := range []string{"no file yet", "old"} {
		if text == "old" {
			require.NoError(t, os.WriteFile(filepath.Join(folder, "deep", "target"), []byte(text), 0o640))
		}
		require.NoError(t, save(filepath.Join(folder, "short", "first")))
		expectFile(t, filepath.Join(folder, "deep", "target"), "new", 0o640, "er", "last")
	}

	if os.Getuid() != 0 {
		require.NoError(t, os.Chmod(path, 0o400))
		assert.ErrorIs(t, save(path), os.ErrPermission, "a file the user may not write is not replaced")
		require.NoError(t, os.Chmod(path, 0o600))
		require.NoError(t, os.WriteFile(path, []byte("old"), 0o600))
		require.NoError(t, os.Chmod(folder, 0o500))
		assert.NoError(t, save(path), "a file in a folder the user may not write is overwritten")
		require.NoError(t, os.Chmod(folder, 0o700))
	}
}

func TestADownloadGoesIntoANamedPipe(t *testing.T) {
	path := filepath.Join(t.TempDir(), "pipe")
	require.NoError(t, syscall.Mkfifo(path, 0o600))
	arrived := make(chan string, 1)
	go func() {
		text, _ := os.ReadFile(path)
		arrived <- string(text)
	}()
	require.NoError(t, saveBody(strings.NewReader("a"), path))
	assert.Equal(t, "a", <-arrived)
	info, err := os.Lstat(path)
	require.NoError(t, err)
	assert.Equal(t, os.ModeNamedPipe, info.Mode().Type())
}
