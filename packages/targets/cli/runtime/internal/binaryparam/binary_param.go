// Package binaryparam opens the file a generated CLI's binary parameter names, where `-` means
// standard input.
package binaryparam

import (
	"io"
	"os"
)

// stdinPaths are the paths that mean standard input: none, `-`, and the Unix stdin device files.
var stdinPaths = map[string]bool{"": true, "-": true, "/dev/fd/0": true, "/dev/stdin": true}

// IsStdin tells whether a path, which must not be empty, means standard input.
func IsStdin(path string) bool { return path != "" && stdinPaths[path] }

// FileOrStdin opens the file at path, or returns stdin when path means standard input. The boolean
// is true when stdin is returned, so the caller reads stdin for nothing else. The caller closes the
// returned reader.
func FileOrStdin(stdin io.ReadCloser, path string) (io.ReadCloser, bool, error) {
	if stdinPaths[path] {
		return stdin, true, nil
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, false, err
	}
	return file, false, nil
}
