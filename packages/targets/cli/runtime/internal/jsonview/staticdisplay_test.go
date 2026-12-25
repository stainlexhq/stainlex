package jsonview

import (
	"regexp"
	"strings"
	"testing"

	"github.com/tidwall/gjson"
)

func TestRenderPretty(t *testing.T) {
	tests := map[string]struct {
		raw   string
		width int
		want  string
	}{
		"a text":           {`"one\ntwo"`, 0, "one\ntwo\n"},
		"a number":         {"12", 80, "12\n"},
		"nothing":          {"", 80, "null\n"},
		"an object":        {`{"id":1,"name":"Rex","is_good":true,"owner":null}`, 80, "id: 1\nname: Rex\nis_good: true\nowner: null\n"},
		"what is empty":    {`{"a":{ },"b":[],"c":""}`, 80, "a: { }\nb: []\nc: \n"},
		"nested values":    {`{"pet":{"tags":["a",{"b":1,"c":[2,3]}]}}`, 80, "pet:\n  tags:\n    - a\n    - b: 1\n      c:\n        - 2\n        - 3\n"},
		"lists in a list":  {`[[1,2],[3]]`, 80, "- - 1\n  - 2\n- - 3\n"},
		"a text of lines":  {`{"text":"one\ntwo","n":1}`, 80, "text:\n  one\n  two\nn: 1\n"},
		"a long text":      {`{"text":"some words that go on and on"}`, 22, "text:\n  some words that go\n  on and on\n"},
		"a long word":      {`["` + strings.Repeat("x", 30) + `"]`, 22, "- " + strings.Repeat("x", 20) + "\n  " + strings.Repeat("x", 10) + "\n"},
		"no width":         {`{"text":"` + strings.Repeat("word ", 50) + `"}`, 0, "text: " + strings.Repeat("word ", 50) + "\n"},
		"a key with lines": {`{"a\nb\r\nc":1}`, 80, `a\nb\r\nc: 1` + "\n"},
		"Windows lines":    {`{"text":"some words that go\r\non"}`, 22, "text:\n  some words that go\r\n  on\n"},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			if got := RenderPretty(gjson.Parse(test.raw), test.width, false); got != test.want {
				t.Errorf("got:\n%s\nwant:\n%s", got, test.want)
			}
		})
	}
}

func TestRenderPrettyInColour(t *testing.T) {
	raw := `{"id":1,"name":"Rex","tags":["a"]}`
	colored := RenderPretty(gjson.Parse(raw), 80, true)
	if !strings.Contains(colored, "\x1b[36mid:\x1b[0m \x1b[33m1\x1b[0m") {
		t.Errorf("got %q", colored)
	}
	plain := RenderPretty(gjson.Parse(raw), 80, false)
	if regexp.MustCompile(`\x1b\[\d*m`).ReplaceAllString(colored, "") != plain {
		t.Errorf("colours changed the layout: %q", colored)
	}
}

func TestRenderPrettyDeep(t *testing.T) {
	raw := strings.Repeat("[", 100_000) + strings.Repeat("]", 100_000)
	if got := RenderPretty(gjson.Parse(raw), 80, false); !strings.HasPrefix(got, strings.Repeat("- ", maxDisplayDepth)+"[[") {
		t.Errorf("got %q", got[:300])
	}
}

func TestEscapeControls(t *testing.T) {
	tests := map[string]string{
		"h\u00e9 \u4e16\n\t": "h\u00e9 \u4e16\n\t",
		"a\x9bb":             "a\ufffdb",
		"\x1b[2J\r\u202e":    `\u001b[2J\u000d\u202e`,
		"a\r\nb\r\r\nc\r":    "a\r\nb" + `\u000d` + "\r\nc" + `\u000d`,
	}
	for text, want := range tests {
		if got := EscapeControls(text); got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	}
}

func TestContainsFold(t *testing.T) {
	tests := []struct {
		text, wanted string
		want         bool
	}{
		{"The Needle", "needle", true}, {"aaaaab", "AAB", true}, {"needl", "needle", false}, {"é", "é", true},
		{"any", "", false}, {"", "a", false}, {"xN", "n", true}, {`a"b`, `"`, true},
	}
	for _, test := range tests {
		if got := containsFold(test.text, test.wanted); got != test.want {
			t.Errorf("containsFold(%q, %q) = %v", test.text, test.wanted, got)
		}
	}
}
