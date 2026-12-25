// Package mocktest stands in for the runtime package of M10 task 802: it runs the CLI built for the test.
package mocktest

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// Run runs the CLI against the test server, and fails the test when it fails.
func Run(t *testing.T, args ...string) {
	t.Helper()
	RunWithInput(t, "", args...)
}

// RunWithInput runs the CLI with input piped to it.
func RunWithInput(t *testing.T, input string, args ...string) {
	t.Helper()
	command := exec.Command(os.Getenv("TEST_CLI_BINARY"), append([]string{"--base-url", os.Getenv("TEST_API_BASE_URL")}, args...)...)
	command.Stdin = strings.NewReader(input)
	if output, err := command.CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, output)
	}
}

// File writes a file and returns its path.
func File(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "file.txt")
	if err := os.WriteFile(path, []byte("file contents"), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}
