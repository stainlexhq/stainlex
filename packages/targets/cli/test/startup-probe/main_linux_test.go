package main

import (
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// TestStartsOnATerminalThatNeverAnswers reads what the program writes and answers none of it.
func TestStartsOnATerminalThatNeverAnswers(t *testing.T) {
	program := filepath.Join(t.TempDir(), "startup-probe")
	if output, err := exec.Command("go", "build", "-o", program, ".").CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, output)
	}
	tests := map[string]struct {
		args []string
		want string // a part of what is written after the first line, or empty when nothing is
		keys string // what the user types
	}{
		"a command":    {[]string{"show", "json"}, `"id"`, ""},
		"a completion": {[]string{"__complete", "sh"}, "words\r\nshow\t\r\n", ""},
		"a man page":   {[]string{"@manpages"}, "", ""},
		"the explorer": {[]string{"show", "explore"}, "\x1b[?1049l", "q"},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			output, isWhole := strings.CutPrefix(runOnTerminal(t, program, test.args, test.keys), "main\r\n")
			if !isWhole {
				t.Errorf("something wrote before main: %q", output)
			}
			if !strings.Contains(output, test.want) || test.want == "" && output != "" {
				t.Errorf("got %q, want %q", output, test.want)
			}
		})
	}
}
