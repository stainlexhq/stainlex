//go:build windows

package jsonview

import (
	"os"
	"syscall"

	"golang.org/x/sys/windows"
)

// resumeSignal is a signal that never comes: Windows does not stop programs.
const resumeSignal = syscall.Signal(-1)

// enableSequences asks a console to send and read escape sequences, which it does only on request.
func enableSequences(input *os.File, output *os.File) error {
	if err := addConsoleMode(input, windows.ENABLE_VIRTUAL_TERMINAL_INPUT); err != nil {
		return err
	}
	return addConsoleMode(output, windows.ENABLE_VIRTUAL_TERMINAL_PROCESSING)
}

// addConsoleMode adds a mode to those a console has.
func addConsoleMode(console *os.File, added uint32) error {
	handle := windows.Handle(console.Fd())
	var mode uint32
	if err := windows.GetConsoleMode(handle, &mode); err != nil {
		return err
	}
	return windows.SetConsoleMode(handle, mode|added)
}
