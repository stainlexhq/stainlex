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

// isClosedReader tells whether a write failed because the program reading the output has ended.
func isClosedReader(err error) bool {
	return errors.Is(err, syscall.EPIPE) || errors.Is(err, io.ErrClosedPipe)
}
