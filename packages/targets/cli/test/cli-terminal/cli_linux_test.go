package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestTheCLIAsksTheTerminalNothing runs the compiled CLI, which CLI_PROGRAM names, on a terminal that never
// answers (ruling R55). Each output is compared from its first byte, so nothing can be written before it.
func TestTheCLIAsksTheTerminalNothing(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(response http.ResponseWriter, _ *http.Request) {
		response.Header().Set("Content-Type", "application/json")
		_, _ = response.Write([]byte(`{"id":"o1"}`))
	}))
	defer server.Close()
	manual := t.TempDir()
	retrieve := []string{"--base-url", server.URL, "--api-key", "k", "orders", "retrieve", "o1"}
	tests := map[string]struct {
		args  []string
		start string // how the output starts
		want  string // a part of it; empty for a command that must write nothing
	}{
		"a command":           {retrieve, "{", `"o1"`},
		"help":                {[]string{"orders", "create", "--help"}, "NAME:", "--address"},
		"a completion":        {[]string{"__complete", "orders", "ret"}, "words\r\nretrieve\t", "Gets one order."},
		"a completion script": {[]string{"@completion", "bash"}, "", "__complete"},
		"a man page":          {[]string{"@manpages", "-o", manual, "--text"}, "", ""},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			environment := []string{"NO_COLOR=1", "HOME=" + t.TempDir()}
			running := startProgram(t, os.Getenv("CLI_PROGRAM"), environment, nil, test.args...)
			if err := running.finish(); err != nil {
				t.Error(err)
			}
			output := running.written
			expectNoQuestion(t, output)
			if !strings.HasPrefix(output, test.start) || !strings.Contains(output, test.want) || test.want == "" && output != "" {
				t.Errorf("got %q, want %q at its start and %q in it", output, test.start, test.want)
			}
		})
	}
	if pages, err := os.ReadDir(filepath.Join(manual, "man1")); err != nil || len(pages) != 1 {
		t.Errorf("the man page is not written: %v, %v", pages, err)
	}
}
