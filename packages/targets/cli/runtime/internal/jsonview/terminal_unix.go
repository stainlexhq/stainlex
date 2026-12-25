//go:build !windows

package jsonview

import "os"

// enableSequences does nothing: every Unix terminal reads and sends escape sequences.
func enableSequences(*os.File, *os.File) error { return nil }
