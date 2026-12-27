package jsonview

import (
	"errors"
	"io"
	"iter"
	"os"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/tidwall/gjson"
)

func TestDecodeKeys(t *testing.T) {
	tests := map[string]struct {
		sent string
		want []string
		rest string
	}{
		"characters":          {"jé世 ", []string{"j", "é", "世", " "}, ""},
		"arrows":              {"\x1b[A\x1b[B\x1bOC\x1bOD", []string{"up", "down", "right", "left"}, ""},
		"other named keys":    {"\x1b[H\x1b[4~\x1b[5~\x1b[6~\r\x7f\b\x02\x06\x03", []string{"home", "end", "pgup", "pgdown", "enter", "backspace", "backspace", "ctrl+b", "ctrl+f", "ctrl+c"}, ""},
		"unknown keys":        {"\x1b[1;5A\x1b[200~\x1bOPq\t\x01\xff", []string{"q"}, ""},
		"escape and a key":    {"\x1bq\x1b\x1b[A", []string{"esc", "q", "esc", "up"}, ""},
		"an escape, so far":   {"q\x1b", []string{"q"}, "\x1b"},
		"a sequence, so far":  {"q\x1b[1;", []string{"q"}, "\x1b[1;"},
		"a character, so far": {"q\xc3", []string{"q"}, "\xc3"},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			if got, rest := decodeKeys(test.sent); !slices.Equal(got, test.want) || rest != test.rest {
				t.Errorf("got %q and %q, want %q and %q", got, rest, test.want, test.rest)
			}
		})
	}
}

// parts is an input that arrives in parts, and then no more of it.
type parts chan string

func (p parts) Read(buffer []byte) (int, error) {
	part, isOpen := <-p
	if !isOpen {
		return 0, io.EOF
	}
	return copy(buffer, part), nil
}

func TestReadKeys(t *testing.T) {
	input := make(parts)
	keys := readKeys(input)
	input <- "\x1b"
	input <- "[A\xc3"
	for _, want := range []string{"up", "é", "esc"} {
		if want == "é" {
			input <- "\xa9\x1b"
		}
		if got := <-keys; got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	}
	close(input)
	if got, isOpen := <-keys; isOpen {
		t.Errorf("got %q after the end", got)
	}
}

// readSize is the size of the terminal in these tests.
func readSize() (int, int, error) { return 40, 5, nil }

func TestRun(t *testing.T) {
	root := newNode(nil, 0, entry{raw: pet})
	root.isOpen = true
	model := newExplorer(root, false)
	var output strings.Builder
	if err := model.run(terminal{input: strings.NewReader("\x1b[Bjp"), output: &output, readSize: readSize}); err != nil {
		t.Fatal(err)
	}
	if model.picked == nil || model.picked.path() != "tags" {
		t.Errorf("got %v", model.picked)
	}
	frames := strings.Split(output.String(), "\x1b[H")
	if len(frames) != 4 || strings.Count(frames[1], "\r\n\x1b[2K") != 4 {
		t.Errorf("got %q", frames)
	}

	items, _ := count(100, nil)
	list := newListExplorer(items, false)
	input := make(parts)
	done := make(chan error)
	shown := make(chan string, 100)
	go func() { done <- list.run(terminal{input: input, output: writeTo(shown), readSize: readSize}) }()
	for !strings.Contains(<-shown, `{"id":3}`) {
	}
	close(input)
	if err := <-done; err == nil {
		t.Error("the end of the input must be an error")
	}
}

func TestRunPassesOnAPanicOfTheItems(t *testing.T) {
	defer func() {
		if got := recover(); got != "a broken page" {
			t.Errorf("got %v", got)
		}
	}()
	list := newListExplorer(func(yield func(gjson.Result, error) bool) {
		if yield(gjson.Parse("1"), nil) {
			panic("a broken page")
		}
	}, false)
	t.Error(list.run(terminal{input: make(parts), output: io.Discard, readSize: readSize}))
}

// expectFrame waits until a text is shown.
func expectFrame(t *testing.T, shown <-chan string, want string) {
	t.Helper()
	timeout := time.After(5 * time.Second)
	for {
		select {
		case frame := <-shown:
			if strings.Contains(frame, want) {
				return
			}
		case <-timeout:
			t.Fatalf("%q is not shown", want)
		}
	}
}

// TestItemsAreShownWhileTheNextPageLoads has a list whose second page never comes.
func TestItemsAreShownWhileTheNextPageLoads(t *testing.T) {
	release := make(chan bool)
	defer close(release)
	list := newListExplorer(func(yield func(gjson.Result, error) bool) {
		_ = yield(gjson.Parse(`{"id":0}`), nil) && yield(gjson.Parse(`{"id":1}`), nil)
		<-release
	}, false)
	input, shown, done := make(parts), make(chan string, 100), make(chan error)
	go func() { done <- list.run(terminal{input: input, output: writeTo(shown), readSize: readSize}) }()
	expectFrame(t, shown, `{"id":1}`)
	input <- "q"
	if err := <-done; err != nil {
		t.Error(err)
	}
}

// TestKeysAreAnsweredDuringASearch has a search that does not end.
func TestKeysAreAnsweredDuringASearch(t *testing.T) {
	root := newNode(nil, 0, entry{raw: pet})
	root.isOpen = true
	model := newExplorer(root, false)
	release := make(chan bool)
	defer close(release)
	model.search = "dog"
	model.find()
	stopped := model.searching
	model.waiting = func(deliver func(func())) { <-release }
	input, shown, done := make(parts), make(chan string, 100), make(chan error)
	go func() { done <- model.run(terminal{input: input, output: writeTo(shown), readSize: readSize}) }()
	expectFrame(t, shown, "searching for")
	input <- "\x1b"
	expectFrame(t, shown, treeHelp[:10])
	if !stopped.isStopped.Load() {
		t.Error("esc must stop the search")
	}
	input <- "q"
	if err := <-done; err != nil {
		t.Error(err)
	}
}

// writeTo is an output that passes on what is written.
type writeTo chan string

func (w writeTo) Write(text []byte) (int, error) {
	w <- string(text)
	return len(text), nil
}

func TestASignalThatEndsTheExplorerIsAnError(t *testing.T) {
	for _, ending := range []os.Signal{syscall.SIGTERM, syscall.SIGHUP} {
		signals := make(chan os.Signal, 1)
		signals <- ending
		root := newNode(nil, 0, entry{raw: "1"})
		err := newExplorer(root, false).run(terminal{input: make(parts), output: io.Discard, signals: signals, readSize: readSize})
		if err == nil || !strings.Contains(err.Error(), ending.String()) {
			t.Errorf("got %v", err)
		}
	}
}

func TestRunEndsOnASignalOrAClosedTerminal(t *testing.T) {
	interrupts := make(chan os.Signal, 1)
	interrupts <- os.Interrupt
	none := iter.Seq2[gjson.Result, error](func(func(gjson.Result, error) bool) {})
	if err := newListExplorer(none, false).run(terminal{input: make(parts), output: io.Discard, signals: interrupts, readSize: readSize}); err != nil {
		t.Error(err)
	}

	reader, writer := io.Pipe()
	failure := errors.New("closed")
	_ = reader.CloseWithError(failure)
	if err := newListExplorer(none, false).run(terminal{input: make(parts), output: writer, readSize: readSize}); !errors.Is(err, failure) {
		t.Errorf("got %v", err)
	}
}
