//go:build !windows

package cmd

import (
	"errors"
	"fmt"
	"io"
	"os"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
)

// enableColor tells whether a terminal shows colours; every Unix terminal is taken to.
func enableColor(*os.File) bool { return true }

// newFileMode returns the mode a new file gets. The system tells the user's mask only when it is changed.
func newFileMode() os.FileMode {
	mask := syscall.Umask(0o077)
	syscall.Umask(mask)
	return 0o666 &^ os.FileMode(mask)
}

// endBy ends the program by a signal it has received, so that a shell script it is part of ends too.
func endBy(received os.Signal) error {
	if number, isNumber := received.(syscall.Signal); isNumber {
		_ = syscall.Kill(os.Getpid(), number)
		// Another thread may get it, a moment later.
		time.Sleep(time.Second)
	}
	return fmt.Errorf("ended by a signal: %v", received)
}

// isTerminalPipe tells whether a pipe leads to a terminal's window, which only happens on Windows.
func isTerminalPipe(*os.File) bool { return false }

// hasInput waits until a pipe or a file has a byte to read or has ended, and tells whether it did within a time limit.
// It reads nothing, so whoever reads next gets every byte. A file that cannot tell counts as ready: reading it says
// what is wrong.
func hasInput(file *os.File, limit time.Duration) bool {
	connection, err := file.SyscallConn()
	if err != nil {
		return true
	}
	isReady := true
	deadline := time.Now().Add(limit)
	_ = connection.Control(func(descriptor uintptr) {
		polled := []unix.PollFd{{Fd: int32(descriptor), Events: unix.POLLIN}}
		for {
			remaining := max(time.Until(deadline), 0)
			count, err := unix.Poll(polled, int(remaining.Milliseconds()))
			if errors.Is(err, unix.EINTR) {
				continue
			}
			isReady = err != nil || count > 0
			return
		}
	})
	return isReady
}

// isClosedReader tells whether a write failed because the program reading the output has ended. Once a pager has
// ended, the pipe to it is closed here too.
func isClosedReader(err error) bool {
	return errors.Is(err, syscall.EPIPE) || errors.Is(err, io.ErrClosedPipe) || errors.Is(err, os.ErrClosed)
}
