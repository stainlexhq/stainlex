package cmd

import (
	"bytes"
	"io"
	"os"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/sys/windows"
)

// openPipe opens a pipe of a name, and returns the side a program writes to and the other one.
func openPipe(t *testing.T, name string) (*os.File, *os.File) {
	t.Helper()
	path := `\\.\pipe\` + name
	wide, err := windows.UTF16PtrFromString(path)
	require.NoError(t, err)
	server, err := windows.CreateNamedPipe(wide, windows.PIPE_ACCESS_INBOUND, windows.PIPE_TYPE_BYTE, 1, 4096, 4096, 0, nil)
	require.NoError(t, err)
	reader := os.NewFile(uintptr(server), path)
	t.Cleanup(func() { reader.Close() })
	writer, err := os.OpenFile(path, os.O_WRONLY, 0)
	require.NoError(t, err)
	t.Cleanup(func() { writer.Close() })
	return writer, reader
}

func TestRecognisesTheWindowOfGitBash(t *testing.T) {
	for name, want := range map[string]bool{
		"msys-dd50a72ab4668b33-pty11-to-master":       true,
		"cygwin-e022582115c10879-pty0-to-master-nat":  true,
		"msys-dd50a72ab4668b33-pty11-from-master":     false,
		"msys-dd50a72ab4668b33-1234-pipe-0x5":         false,
		"other-msys-dd50a72ab4668b33-pty11-to-master": false,
	} {
		writer, reader := openPipe(t, name)
		target := describeScreen(writer)
		assert.Equal(t, want, target.isPipedTerminal, name)
		assert.False(t, target.isTerminal || target.isColored, name)
		if want {
			require.NoError(t, ShowText(writer, "a\x1b[2J"))
			require.NoError(t, writer.Close())
			shown, err := io.ReadAll(reader)
			require.NoError(t, err)
			assert.Equal(t, `a\u001b[2J`+"\n", string(shown))
		}
	}
	file, err := os.Create(t.TempDir() + "/msys-1-pty1-to-master")
	require.NoError(t, err)
	defer file.Close()
	assert.False(t, describeScreen(file).isPipedTerminal, "a file")
	assert.False(t, describeScreen(&bytes.Buffer{}).isPipedTerminal)
	assert.Error(t, showBody(strings.NewReader("\x00"), io.Discard, screen{isPipedTerminal: true}))
}
