//go:build windows

package cmd

import (
	"errors"
	"io"
	"os"

	"golang.org/x/sys/windows"
)

// enableColor asks a console to understand colour codes, which older ones do only on request. It returns
// false when the console cannot.
func enableColor(console *os.File) bool {
	handle := windows.Handle(console.Fd())
	var mode uint32
	if err := windows.GetConsoleMode(handle, &mode); err != nil {
		return false
	}
	return windows.SetConsoleMode(handle, mode|windows.ENABLE_VIRTUAL_TERMINAL_PROCESSING) == nil
}

// isClosedReader tells whether a write failed because the program reading the output has ended. Once a pager has
// ended, the pipe to it is closed here too.
func isClosedReader(err error) bool {
	return errors.Is(err, windows.ERROR_BROKEN_PIPE) || errors.Is(err, windows.ERROR_NO_DATA) ||
		errors.Is(err, io.ErrClosedPipe) || errors.Is(err, os.ErrClosed)
}
