//go:build !windows

package cmd

import (
	"errors"
	"io"
	"os"
	"syscall"
)

// enableColor tells whether a terminal shows colours; every Unix terminal is taken to.
func enableColor(*os.File) bool { return true }

// isTerminalPipe tells whether a pipe leads to a terminal's window, which only happens on Windows.
func isTerminalPipe(*os.File) bool { return false }

// isClosedReader tells whether a write failed because the program reading the output has ended. Once a pager has
// ended, the pipe to it is closed here too.
func isClosedReader(err error) bool {
	return errors.Is(err, syscall.EPIPE) || errors.Is(err, io.ErrClosedPipe) || errors.Is(err, os.ErrClosed)
}
