package binaryparam

import (
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestStdinPaths(t *testing.T) {
	stdin := io.NopCloser(strings.NewReader("piped"))
	for _, path := range []string{"", "-", "/dev/fd/0", "/dev/stdin"} {
		reader, usesStdin, err := FileOrStdin(stdin, path)
		require.NoError(t, err)
		assert.True(t, usesStdin, path)
		assert.Equal(t, stdin, reader, path)
	}
}

func TestFilePath(t *testing.T) {
	path := filepath.Join(t.TempDir(), "upload.bin")
	require.NoError(t, os.WriteFile(path, []byte("file"), 0o600))

	reader, usesStdin, err := FileOrStdin(io.NopCloser(strings.NewReader("piped")), path)
	require.NoError(t, err)
	defer reader.Close()
	assert.False(t, usesStdin)
	content, err := io.ReadAll(reader)
	require.NoError(t, err)
	assert.Equal(t, "file", string(content))
}

func TestMissingFile(t *testing.T) {
	_, usesStdin, err := FileOrStdin(nil, filepath.Join(t.TempDir(), "missing"))
	assert.Error(t, err)
	assert.False(t, usesStdin)
}
