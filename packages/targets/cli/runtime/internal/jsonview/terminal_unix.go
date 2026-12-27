//go:build !windows

package jsonview

import (
	"os"
	"syscall"
)

// resumeSignal is what a program gets when it goes on after it was stopped, as by the shell's fg.
const resumeSignal = syscall.SIGCONT

// enableSequences does nothing: every Unix terminal reads and sends escape sequences.
func enableSequences(*os.File, *os.File) error { return nil }
