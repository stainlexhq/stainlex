//go:build windows

package cmd

import (
	"errors"
	"fmt"
	"io"
	"os"
	"regexp"
	"time"
	"unsafe"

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

// newFileMode returns the mode a new file gets; the folder decides who may read it.
func newFileMode() os.FileMode { return 0o666 }

// endBy returns the error that ends the program after a signal; Windows has no other way.
func endBy(received os.Signal) error {
	return fmt.Errorf("ended by a signal: %v", received)
}

// terminalPipeName matches the name of the pipe from a program to a terminal's window that Cygwin's library makes,
// which Git Bash and MSYS2 use too.
var terminalPipeName = regexp.MustCompile(`^\\(cygwin|msys)-[0-9a-f]+-pty\d+-to-master(-\w+)?$`)

// isTerminalPipe tells whether a file is a pipe to such a window.
func isTerminalPipe(file *os.File) bool {
	handle := windows.Handle(file.Fd())
	if kind, err := windows.GetFileType(handle); err != nil || kind != windows.FILE_TYPE_PIPE {
		return false
	}
	// Windows fills in the length of the name in bytes, and the name.
	var info struct {
		length uint32
		name   [windows.MAX_PATH]uint16
	}
	size := uint32(unsafe.Sizeof(info))
	if err := windows.GetFileInformationByHandleEx(handle, windows.FileNameInfo, (*byte)(unsafe.Pointer(&info)), size); err != nil {
		return false
	}
	return terminalPipeName.MatchString(windows.UTF16ToString(info.name[:info.length/2]))
}

// peekNamedPipe tells how much a pipe, named or not, has to read. It fails for a pipe whose writer is gone, once
// everything is read, and for what is no pipe.
var peekNamedPipe = windows.NewLazySystemDLL("kernel32.dll").NewProc("PeekNamedPipe")

// inputCheckTime is how often a silent pipe is looked at. Windows has no call that waits for a pipe and reads nothing.
const inputCheckTime = 10 * time.Millisecond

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
	_ = connection.Control(func(handle uintptr) {
		for {
			var waiting uint32
			succeeded, _, _ := peekNamedPipe.Call(handle, 0, 0, 0, uintptr(unsafe.Pointer(&waiting)), 0)
			isReady = succeeded == 0 || waiting > 0
			if isReady || time.Now().After(deadline) {
				return
			}
			time.Sleep(inputCheckTime)
		}
	})
	return isReady
}

// isClosedReader tells whether a write failed because the program reading the output has ended. Once a pager has
// ended, the pipe to it is closed here too.
func isClosedReader(err error) bool {
	return errors.Is(err, windows.ERROR_BROKEN_PIPE) || errors.Is(err, windows.ERROR_NO_DATA) ||
		errors.Is(err, io.ErrClosedPipe) || errors.Is(err, os.ErrClosed)
}
