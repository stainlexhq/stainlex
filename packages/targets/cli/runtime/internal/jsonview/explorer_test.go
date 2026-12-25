package jsonview

import (
	"bytes"
	"errors"
	"iter"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"
	"unicode"

	"github.com/mattn/go-runewidth"
	"github.com/tidwall/gjson"
)

// press gives a copy of a model keys, one after another, and does the work they ask for.
func press(t *testing.T, model explorer, keys ...string) explorer {
	t.Helper()
	for _, key := range keys {
		model.press(key)
		settle(&model)
	}
	return model
}

// search gives a copy of a model a text to search for.
func search(t *testing.T, model explorer, wanted string) explorer {
	t.Helper()
	return press(t, press(t, press(t, model, "/"), strings.Split(wanted, "")...), "enter")
}

// settle does all the work a model has beside it.
func settle(model *explorer) {
	for next := model.nextWork(); next != nil; next = model.nextWork() {
		next(func(result func()) { result() })
	}
}

// resize gives a copy of a model a new size.
func resize(model explorer, width int, height int) explorer {
	model.resize(width, height)
	return model
}

// open returns the explorer of a value on a screen of a size.
func open(t *testing.T, raw string, width int, height int) explorer {
	t.Helper()
	root := newNode(nil, 0, entry{raw: raw})
	root.isOpen = true
	return resize(*newExplorer(root, false), width, height)
}

// expectRows compares the rows on the screen, without the status line and empty rows.
func expectRows(t *testing.T, model explorer, want ...string) {
	t.Helper()
	lines := strings.Split(model.view(), "\n")
	got := strings.TrimRight(strings.Join(lines[:len(lines)-1], "\n"), "\n")
	if got != strings.Join(want, "\n") {
		t.Errorf("got:\n%s\nwant:\n%s", got, strings.Join(want, "\n"))
	}
}

// status returns the line under the rows.
func status(model explorer) string {
	view := model.view()
	return view[strings.LastIndex(view, "\n")+1:]
}

const pet = `{"name": "Rex", "tags": ["good", {"text": "Dog"}], "none": {}, "age": 3}`

func TestFold(t *testing.T) {
	model := open(t, pet, 60, 12)
	expectRows(t, model,
		`> ▾ `,
		`      name: "Rex"`,
		`    ▸ tags: ["good", {"text": "Dog"}]`,
		`      none: {}`,
		`      age: 3`)

	model = press(t, model, "down", "j", "right", "l")
	expectRows(t, model,
		`  ▾ `,
		`      name: "Rex"`,
		`    ▾ tags: `,
		`>       0: "good"`,
		`      ▸ 1: {"text": "Dog"}`,
		`      none: {}`,
		`      age: 3`)
	if got := status(model); !strings.HasPrefix(got, "tags.0 · ") {
		t.Errorf("got %q", got)
	}

	model = press(t, model, "left", "h")
	expectRows(t, model,
		`  ▾ `,
		`      name: "Rex"`,
		`>   ▸ tags: ["good", {"text": "Dog"}]`,
		`      none: {}`,
		`      age: 3`)

	model = press(t, model, "down", "right", "enter", "end", "down")
	expectRows(t, model,
		`  ▾ `,
		`      name: "Rex"`,
		`    ▸ tags: ["good", {"text": "Dog"}]`,
		`      none: {}`,
		`>     age: 3`)

	expectRows(t, press(t, model, "home", "enter"), `> ▸ {"name": "Rex", "tags": ["good", {"text": "Dog"}], "non…`)
}

func TestScroll(t *testing.T) {
	model := open(t, "[0,1,2,3,4,5,6,7,8,9]", 40, 4)
	expectRows(t, press(t, model, "down", "down", "down"), "      0: 0", "      1: 1", ">     2: 2")
	expectRows(t, press(t, model, "end"), "      7: 7", "      8: 8", ">     9: 9")
	expectRows(t, press(t, model, "G", "up", "k", "k"), ">     6: 6", "      7: 7", "      8: 8")
	expectRows(t, press(t, model, "pgdown"), "      0: 0", "      1: 1", ">     2: 2")
	expectRows(t, press(t, model, "G", "pgup", "g"), "> ▾ ", "      0: 0", "      1: 1")
}

func TestScalar(t *testing.T) {
	for _, raw := range []string{`"text"`, "null", " 12 "} {
		model := press(t, open(t, raw, 40, 4), "enter", "right", "left", "down", "up")
		expectRows(t, model, ">   "+strings.TrimSpace(raw))
	}
}

func TestSearch(t *testing.T) {
	model := press(t, open(t, pet, 80, 12), "/", "backspace", "d", "O", "x", "backspace", "g", "enter")
	expectRows(t, model,
		`  ▾ `,
		`      name: "Rex"`,
		`    ▾ tags: `,
		`        0: "good"`,
		`      ▾ 1: `,
		`>         text: "Dog"`,
		`      none: {}`,
		`      age: 3`)

	model = press(t, open(t, pet, 80, 12), "/", "e", "enter")
	if got := model.cursor.path(); got != "name" {
		t.Errorf("a key: got %q", got)
	}
	for _, want := range []string{"tags.1.text", "none", "age", "name"} {
		model = press(t, model, "n")
		if got := model.cursor.path(); got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	}
	if got := status(model); !strings.HasPrefix(got, "search went on from the start") {
		t.Errorf("got %q", got)
	}

	missing := press(t, model, "/", "q", "enter")
	if got := status(missing); !strings.HasPrefix(got, `"q" is not here`) || missing.cursor != model.cursor {
		t.Errorf("got %q", got)
	}
	if left := press(t, model, "/", "a", "esc"); left.isSearching || left.cursor != model.cursor {
		t.Error("esc must leave the search where it was")
	}
}

func TestRaw(t *testing.T) {
	model := press(t, open(t, `{"text": "one two\nthree"}`, 10, 4), "down", "r")
	expectRows(t, model, `"one two\n`, `three"`)
	expectRows(t, press(t, model, "down", "down"), `three"`)
	expectRows(t, press(t, model, "end", "up"), `"one two\n`, `three"`)
	expectRows(t, resize(model, 7, 4), `"one tw`, `o\nthre`, `e"`)
	if model = press(t, model, "r"); model.raw != nil {
		t.Error("r must return to the tree")
	}
}

func TestRawWithWindowsLines(t *testing.T) {
	model := press(t, open(t, "{\r\n\"a\": 12345,\r\n\r\n\"b\": 1\r\n}", 10, 8), "r")
	expectRows(t, model, "{", `"a": 12345`, ",", "", `"b": 1`, "}")
}

func TestPrintAndQuit(t *testing.T) {
	for _, keys := range [][]string{{"q"}, {"esc"}, {"ctrl+c"}, {"/", "ctrl+c"}, {"r", "q"}, {"p"}} {
		if model := press(t, open(t, pet, 40, 10), keys...); !model.isDone {
			t.Errorf("%q must quit", keys)
		}
	}

	var output bytes.Buffer
	picked := press(t, open(t, pet, 40, 10), "down", "down", "enter", "end", "up", "up", "p")
	if err := picked.finish(&output); err != nil {
		t.Fatal(err)
	}
	if got, want := output.String(), "{\n  \"text\": \"Dog\"\n}\n"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestPrintADeepValue(t *testing.T) {
	raw := strings.Repeat("[", 10_000) + strings.Repeat("]", 10_000)
	var output bytes.Buffer
	picked := press(t, open(t, raw, 40, 10), "p")
	if err := picked.finish(&output); err != nil || output.String() != raw+"\n" {
		t.Errorf("got %v and %d bytes", err, output.Len())
	}
}

// count returns a list of count numbers, and how many of them were fetched so far.
func count(count int, failure error) (iter.Seq2[gjson.Result, error], *int) {
	fetched := 0
	return func(yield func(gjson.Result, error) bool) {
		for ; fetched < count; fetched++ {
			if !yield(gjson.Parse(`{"id":`+strconv.Itoa(fetched)+`}`), nil) {
				return
			}
		}
		if failure != nil {
			yield(gjson.Result{}, failure)
		}
	}, &fetched
}

// openList returns the explorer of a list, its first items fetched.
func openList(t *testing.T, items iter.Seq2[gjson.Result, error]) explorer {
	t.Helper()
	model := *newListExplorer(items, false)
	model.width, model.height = 60, 3
	settle(&model)
	return model
}

func TestItems(t *testing.T) {
	items, fetched := count(1000, nil)
	model := openList(t, items)
	expectRows(t, model, `> ▸ 0: {"id":0}`, `  ▸ 1: {"id":1}`, `  ▸ 2: {"id":2}`)
	if *fetched > 10 {
		t.Errorf("fetched %d items for a screen of 3", *fetched)
	}
	model = press(t, model, "down", "down", "down", "right", "down")
	expectRows(t, model, `  ▸ 2: {"id":2}`, `  ▾ 3: `, `>     id: 3`)
	if got := status(model); !strings.HasPrefix(got, "id · ") {
		t.Errorf("a path starts at the item: got %q", got)
	}
	model = press(t, model, "/", "9", "9", "9", "enter")
	if got := status(model); !strings.Contains(got, "items fetched so far") {
		t.Errorf("got %q", got)
	}
	if err := model.finish(&bytes.Buffer{}); err != nil || *fetched > 20 {
		t.Errorf("got %v after %d items", err, *fetched)
	}
	items, _ = count(5, nil)
	model = press(t, openList(t, items), "home", "left", "up")
	expectRows(t, model, `> ▸ 0: {"id":0}`, `  ▸ 1: {"id":1}`, `  ▸ 2: {"id":2}`)
}

func TestItemsEnd(t *testing.T) {
	none, _ := count(0, nil)
	model := press(t, openList(t, none), "down", "enter", "p", "n", "r")
	if got := status(model); !strings.HasPrefix(got, "no items") {
		t.Errorf("got %q", got)
	}

	failure := errors.New("no \x1b[31mconnection\nat all")
	some, _ := count(2, failure)
	model = openList(t, some)
	expectRows(t, model, `> ▸ 0: {"id":0}`, `  ▸ 1: {"id":1}`)
	if got := status(model); !strings.HasPrefix(got, `the list ended early: no \u001b[31mconnection at all`) {
		t.Errorf("got %q", got)
	}
	if err := model.finish(&bytes.Buffer{}); !errors.Is(err, failure) {
		t.Errorf("got %v", err)
	}
}

// TestQuitWhileFetching quits while an item is on its way, whose reading cannot be ended.
func TestQuitWhileFetching(t *testing.T) {
	started, release := make(chan bool), make(chan bool)
	model := *newListExplorer(func(yield func(gjson.Result, error) bool) {
		started <- true
		<-release
	}, false)
	fetch := model.nextWork()
	done := make(chan bool)
	go func() { fetch(func(func()) {}); done <- true }()
	<-started
	if got := status(model); !strings.HasPrefix(got, "fetching") {
		t.Errorf("got %q", got)
	}
	if err := model.finish(&bytes.Buffer{}); err != nil {
		t.Error(err)
	}
	close(release)
	<-done
}

// TestNothingControlsTheTerminal shows hostile text everywhere the explorer shows the API's text.
func TestNothingControlsTheTerminal(t *testing.T) {
	// As control bytes in the JSON itself, which some servers send, and as escapes.
	hostile := "\x1b]0;owned\a\x1b[2J\u009b31m\u202e\x7f\r" + `\u001b[2J\u009b\u202e\r`
	raw := `{"` + hostile + `": {"` + hostile + `": "` + hostile + `"}, "list": ["` + hostile + `"]}`
	model := open(t, raw, 200, 12)
	typed := strings.Split(hostile, "")
	views := []string{RenderPretty(gjson.Parse(raw), 80, false), RenderPretty(gjson.Parse(raw), 0, false)}
	for _, keys := range [][]string{
		{}, {"down", "enter", "down"}, {"down", "r"}, append([]string{"/"}, typed...), append(append([]string{"/"}, typed...), "enter"),
	} {
		shown := press(t, model, keys...)
		views = append(views, shown.view())
	}
	var printed bytes.Buffer
	picked := press(t, model, "home", "p")
	if err := picked.finish(&printed); err != nil {
		t.Fatal(err)
	}
	for index, view := range append(views, printed.String()) {
		if at := strings.IndexFunc(view, func(char rune) bool {
			return char != '\n' && (unicode.IsControl(char) || char == '\u202e')
		}); at >= 0 {
			t.Errorf("view %d has a control character: %q", index, view[max(0, at-20):min(len(view), at+20)])
		}
	}
}

func TestRowsFitTheScreen(t *testing.T) {
	raw := `{"` + strings.Repeat("k", 50) + `": "世界世界世界世界世界世界", "deep": ` +
		strings.Repeat(`{"a":`, 40) + "1" + strings.Repeat("}", 40) + "}"
	for _, width := range []int{1, 7, 24, 80} {
		model := press(t, open(t, raw, width, 60), "/", "1", "enter")
		for _, line := range strings.Split(model.view(), "\n") {
			if got := runewidth.StringWidth(line); got > max(width, 8) {
				t.Errorf("width %d: %q takes %d columns", width, line, got)
			}
		}
	}
}

// TestLargeDocument holds every key press on a document of 50 MB to a time a user hardly notices, with room
// for a slow machine.
func TestLargeDocument(t *testing.T) {
	const limit = 2 * time.Second
	// A search does not hold up the keys.
	const searchLimit = 10 * time.Second
	documents := map[string]string{
		"objects": "[" + strings.Repeat(`{"id":123,"name":"Rex","tags":["a","b"],"text":"caf\u00e9 au lait"},`, 750_000) + `{"id":"needle"}]`,
		"numbers": "[" + strings.Repeat("1,", 25_000_000) + "2]",
		"a text":  `{"text":"` + strings.Repeat("word \\n", 7_000_000) + `","last":"needle"}`,
		"nested":  strings.Repeat("[", 25_000_000) + strings.Repeat("]", 25_000_000),
		"levels":  strings.Repeat(`{"a":`, 900) + "[" + strings.Repeat(`"word",`, 6_000_000) + `"needle"]` + strings.Repeat("}", 900),
	}
	for name, raw := range documents {
		t.Run(name, func(t *testing.T) {
			model := open(t, raw, 120, 40)
			for _, key := range []string{"down", "enter", "pgdown", "r", "pgdown", "end", "r", "end", "home", "enter", "enter"} {
				start := time.Now()
				model = press(t, model, key)
				_ = model.view()
				if took := time.Since(start); took > limit {
					t.Errorf("%s took %v", key, took)
				}
			}
			// The last is in the text of the first two, and matches nothing.
			for _, wanted := range []string{"needle", "missing", `",`, `":`} {
				start := time.Now()
				model = search(t, model, wanted)
				if took := time.Since(start); took > searchLimit {
					t.Errorf("a search for %s took %v", wanted, took)
				}
				if wanted == "needle" && strings.Contains(raw, wanted) && !strings.Contains(model.cursor.raw, wanted) {
					t.Errorf("found %q", fitLine(model.cursor.raw, 40))
				}
			}
		})
	}
}

// TestColours shows that colours change no text.
func TestColours(t *testing.T) {
	model := open(t, pet, 60, 12)
	plain := model.view()
	model.isColored = true
	colored := model.view()
	for _, want := range []string{"\x1b[7m> ▾ \x1b[0m", "\x1b[36mname: \x1b[0m\"Rex\"", "\x1b[2marrows"} {
		if !strings.Contains(colored, want) {
			t.Errorf("%q is not in %q", want, colored)
		}
	}
	if got := regexp.MustCompile(`\x1b\[\d*m`).ReplaceAllString(colored, ""); got != plain {
		t.Errorf("got %q, want %q", got, plain)
	}
}
