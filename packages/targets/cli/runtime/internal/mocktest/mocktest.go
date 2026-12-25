// Package mocktest runs the CLI against a mock server for the tests of its commands. The commands keep the
// values of their flags between runs, so each run starts the built program anew.
package mocktest

import (
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

// defaultBaseURL is where the mock server listens when TEST_API_BASE_URL does not say.
const defaultBaseURL = "http://localhost:4010"

// buildFolderPattern names the folders the CLI is built in, under the system's temporary folder.
const buildFolderPattern = "{{binary}}-mocktest-*"

// buildCLI builds the CLI once per test run, and returns the program's path.
var buildCLI = sync.OnceValues(func() (string, error) {
	removeOldBuilds()
	folder, err := os.MkdirTemp("", buildFolderPattern)
	if err != nil {
		return "", err
	}
	program := filepath.Join(folder, "{{binary}}")
	if runtime.GOOS == "windows" {
		program += ".exe"
	}
	build := exec.Command("go", "build", "-o", program, "stainlex.invalid/cli/cmd/{{binary}}")
	if output, err := build.CombinedOutput(); err != nil {
		return "", fmt.Errorf("the CLI does not build: %w\n%s", err, output)
	}
	return program, nil
})

// removeOldBuilds removes what test runs of the days before built: a test run is not told when it ends, so it
// cannot remove its own.
func removeOldBuilds() {
	folders, _ := filepath.Glob(filepath.Join(os.TempDir(), buildFolderPattern))
	for _, folder := range folders {
		if info, err := os.Stat(folder); err == nil && time.Since(info.ModTime()) > 24*time.Hour {
			_ = os.RemoveAll(folder)
		}
	}
}

// Run runs the CLI with arguments against the mock server, and fails the test when the CLI fails.
func Run(t *testing.T, args ...string) {
	t.Helper()
	run(t, nil, args)
}

// RunWithInput does what Run does, with input piped to the CLI.
func RunWithInput(t *testing.T, input string, args ...string) {
	t.Helper()
	run(t, &input, args)
}

// File writes a small file, which is removed after the test, and returns its path.
func File(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "file.txt")
	if err := os.WriteFile(path, []byte("file contents\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

// run runs the CLI, with nothing piped to it when input is nil.
func run(t *testing.T, input *string, args []string) {
	t.Helper()
	program, err := buildCLI()
	if err != nil {
		t.Fatal(err)
	}
	baseURL := os.Getenv("TEST_API_BASE_URL")
	if baseURL == "" {
		baseURL = defaultBaseURL
	}
	address, err := url.Parse(baseURL)
	if err == nil && address.Hostname() == "" {
		err = errors.New("it names no host")
	}
	if err != nil {
		t.Fatalf("TEST_API_BASE_URL is not a URL: %v", err)
	}

	if err := checkServer(address); err != nil {
		t.Fatalf("no mock server answers at %s: run ./scripts/test, which starts one, or set TEST_API_BASE_URL (%v)", baseURL, err)
	}

	proxy := refuseRequests(t)
	command := exec.CommandContext(t.Context(), program, append([]string{"--base-url", baseURL}, args...)...)
	command.Env = append(os.Environ(),
		"HTTP_PROXY="+proxy, "HTTPS_PROXY="+proxy, "NO_PROXY="+address.Hostname(), "REQUEST_METHOD=")
	if input != nil {
		command.Stdin = strings.NewReader(*input)
	}
	if output, err := command.CombinedOutput(); err != nil {
		t.Errorf("%q failed: %v\n%s", args, err, output)
	}
}

// checkServer returns an error when nothing listens at an address, so that a test run with no mock server says
// so, rather than that a command failed.
func checkServer(address *url.URL) error {
	port := address.Port()
	if port == "" {
		port = address.Scheme // The dialer knows the ports of http and https by name.
	}
	connection, err := net.DialTimeout("tcp", net.JoinHostPort(address.Hostname(), port), 10*time.Second)
	if err != nil {
		return err
	}
	return connection.Close()
}

// refuseRequests starts a proxy for every host but the mock server's, and returns its address. It answers no
// request, and fails the test for each one, so a test never reaches a real API.
func refuseRequests(t *testing.T) string {
	t.Helper()
	proxy := httptest.NewServer(http.HandlerFunc(func(response http.ResponseWriter, request *http.Request) {
		t.Errorf("the CLI called %s, which is not the mock server", request.Host)
		response.WriteHeader(http.StatusForbidden)
	}))
	t.Cleanup(proxy.Close)
	return proxy.URL
}
