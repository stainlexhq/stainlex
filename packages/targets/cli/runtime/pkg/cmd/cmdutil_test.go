package cmd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"iter"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
	"unicode"

	"stainlex.invalid/runtime/option"

	"github.com/goccy/go-yaml"
	"github.com/itchyny/json2yaml"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
	"github.com/tidwall/pretty"
	"github.com/urfave/cli/v3"
)

// TestMain also plays the user's pager, and a CLI whose reader goes away: a test starts this binary again
// with CMDUTIL_TEST_ROLE set.
func TestMain(m *testing.M) {
	switch os.Getenv("CMDUTIL_TEST_ROLE") {
	case "pager":
		var err error
		if limit, _ := strconv.Atoi(os.Getenv("CMDUTIL_TEST_LIMIT")); limit > 0 {
			_, err = io.CopyN(os.Stdout, os.Stdin, int64(limit))
		} else {
			_, err = io.Copy(os.Stdout, os.Stdin)
		}
		if err != nil {
			os.Exit(1)
		}
		os.Exit(0)
	case "broken pager":
		os.Exit(3)
	case "endless":
		if err := ShowJSONIterator(endlessItems(new(int)), 0, DisplayOptions{Output: os.Stdout, Format: "jsonl"}); err != nil {
			os.Stderr.WriteString(err.Error())
			os.Exit(1)
		}
		os.Exit(0)
	case "stalled list":
		playStalledList()
	case "stalled download":
		playStalledDownload()
	case "piped command":
		playPipedCommand()
	}
	os.Exit(m.Run())
}

// playStalledList shows a list that opens the pager and then waits for its next page.
func playStalledList() {
	items := func(yield func(gjson.Result, error) bool) {
		for range pagerMargin + 2 {
			if !yield(gjson.Parse("1"), nil) {
				return
			}
		}
		os.Stdout.WriteString("stalled\n")
		if os.Getenv("CMDUTIL_TEST_ENDS") == "" {
			time.Sleep(time.Minute)
		}
	}
	target := screen{isTerminal: true, width: 80, height: pagerMargin + pagerMargin + 1}
	if err := showItems(items, DisplayOptions{Output: os.Stdout}, target); err != nil {
		os.Stderr.WriteString(err.Error())
		os.Exit(1)
	}
	os.Exit(0)
}

// clearColorSettings gives a test an environment that says nothing about colour or pagers.
func clearColorSettings(t *testing.T) {
	t.Helper()
	for _, name := range []string{"NO_COLOR", "FORCE_COLOR", "PAGER", "TERM"} {
		t.Setenv(name, "")
	}
}

// listItems is a list of JSON values, then an error if there is one.
func listItems(failure error, values ...string) iter.Seq2[gjson.Result, error] {
	return func(yield func(gjson.Result, error) bool) {
		for _, value := range values {
			if !yield(gjson.Parse(value), nil) {
				return
			}
		}
		if failure != nil {
			yield(gjson.Result{}, failure)
		}
	}
}

// endlessItems is a list without an end, which counts the items it was asked for.
func endlessItems(asked *int) iter.Seq2[gjson.Result, error] {
	return func(yield func(gjson.Result, error) bool) {
		for {
			*asked++
			if !yield(gjson.Parse(`{"n":`+strconv.Itoa(*asked)+`}`), nil) {
				return
			}
		}
	}
}

// show prints one value and returns the output.
func show(t *testing.T, value string, options DisplayOptions) string {
	t.Helper()
	var output bytes.Buffer
	options.Output = &output
	require.NoError(t, ShowJSON(gjson.Parse(value), options))
	return output.String()
}

// captureStderr returns what a function writes to stderr.
func captureStderr(t *testing.T, run func()) string {
	t.Helper()
	reader, writer, err := os.Pipe()
	require.NoError(t, err)
	previous := os.Stderr
	os.Stderr = writer
	defer func() { os.Stderr = previous }()
	run()
	require.NoError(t, writer.Close())
	written, err := io.ReadAll(reader)
	require.NoError(t, err)
	return string(written)
}

func TestPrintsPlainJSONWhenStdoutIsNotATerminal(t *testing.T) {
	clearColorSettings(t)
	want := "{\n  \"id\": \"a\",\n  \"n\": 1.0\n}\n"
	for _, format := range []string{"", "auto", "json", "JSON", "explore"} {
		assert.Equal(t, want, show(t, `{"id":"a","n":1.0}`, DisplayOptions{Format: format}), format)
	}
}

func TestEachFormat(t *testing.T) {
	clearColorSettings(t)
	const value = `{ "b": [1, 2],  "a": null }`
	assert.Equal(t, value+"\n", show(t, value, DisplayOptions{Format: "raw"}))
	assert.Equal(t, `{"b":[1,2],"a":null}`+"\n", show(t, value, DisplayOptions{Format: "jsonl"}))
	assert.Equal(t, "b:\n  - 1\n  - 2\na: null\n", show(t, value, DisplayOptions{Format: "yaml"}))
	assert.Equal(t, "b:\n  - 1\n  - 2\na: null\n", show(t, value, DisplayOptions{Format: "pretty"}))
	assert.ErrorContains(t, ShowJSON(gjson.Parse("1"), DisplayOptions{Format: "xml", Output: io.Discard}), `"xml"`)
}

// TestVeryDeepJSONIsPrintedAsSent has a small response that would be many times as long with each line indented.
func TestVeryDeepJSONIsPrintedAsSent(t *testing.T) {
	clearColorSettings(t)
	nest := func(levels int) string { return strings.Repeat("[", levels) + strings.Repeat("]", levels) }
	for _, value := range []string{nest(101), nest(20_000), strings.Repeat(`{"a": `, 20_000) + "1" + strings.Repeat("}", 20_000)} {
		assert.True(t, value+"\n" == show(t, value, DisplayOptions{Format: "json"}), "%d bytes", len(value))
		t.Setenv("FORCE_COLOR", "1")
		colored := show(t, value, DisplayOptions{Format: "json"})
		assert.True(t, value+"\n" == colorCode.ReplaceAllString(colored, ""), "%d bytes in colour", len(value))
		t.Setenv("FORCE_COLOR", "")
	}
	// Up to the limit, and with brackets in a text, it is laid out as before.
	for _, value := range []string{nest(100), `{"b": [1, {"c": null}],"a":"` + nest(500) + `"}`, ` [ ] `, `"x"`, "1.0"} {
		assert.Equal(t, strings.TrimSpace(string(pretty.Pretty([]byte(value))))+"\n", show(t, value, DisplayOptions{Format: "json"}))
	}
}

// TestVeryDeepYAMLIsCompactJSON has a small response that would be many times as long with each line indented.
func TestVeryDeepYAMLIsCompactJSON(t *testing.T) {
	clearColorSettings(t)
	const inner = `{"text": "a: \"b - #\n \\ud83d \/ é", "face": "\ud83d\uDE00", "half": "\ud83d", "n": [1.5, true, null, {}]}`
	nest := func(levels int, inner string) string {
		return strings.Repeat("{\r\n\t\"a\": [", levels/2) + inner + strings.Repeat("]}", levels/2)
	}
	for _, levels := range []int{100, 1_000, 20_000} {
		value := nest(levels, inner)
		assert.Less(t, len(show(t, value, DisplayOptions{Format: "yaml"})), len(value)+100, "%d levels", levels)
	}
	var want, got any
	value := nest(100, inner)
	require.NoError(t, json.Unmarshal([]byte(value), &want))
	require.NoError(t, yaml.Unmarshal([]byte(show(t, value, DisplayOptions{Format: "yaml"})), &got))
	text, err := json.Marshal(got)
	require.NoError(t, err)
	wantText, err := json.Marshal(want)
	require.NoError(t, err)
	assert.JSONEq(t, string(wantText), string(text))

	// Up to the limit it is written as before.
	for _, value := range []string{nest(96, inner), inner, nest(100, "1"), "[]", `"x"`} {
		var before strings.Builder
		require.NoError(t, json2yaml.Convert(&before, strings.NewReader(value)))
		assert.Equal(t, strings.TrimSuffix(before.String(), "\n")+"\n", show(t, value, DisplayOptions{Format: "yaml"}))
	}
}

func TestTransformAndRawOutput(t *testing.T) {
	clearColorSettings(t)
	const value = `{"id": "a\nb", "n": 12345678901234567890}`
	assert.Equal(t, "\"a\\nb\"\n", show(t, value, DisplayOptions{Transform: "id"}))
	assert.Equal(t, "a\nb\n", show(t, value, DisplayOptions{Transform: "id", RawOutput: true}))
	assert.Equal(t, "12345678901234567890\n", show(t, value, DisplayOptions{Transform: "n", RawOutput: true}))
	assert.Equal(t, "null\n", show(t, value, DisplayOptions{Transform: "missing"}))
	assert.Equal(t, "null\n", show(t, "", DisplayOptions{}))
}

func TestFallsBackFromExploreWithAWarningOnlyWhenExplicit(t *testing.T) {
	clearColorSettings(t)
	for _, isExplicit := range []bool{true, false} {
		var output bytes.Buffer
		options := DisplayOptions{Format: "explore", IsFormatExplicit: isExplicit, Output: &output}
		warning := captureStderr(t, func() {
			require.NoError(t, ShowJSON(gjson.Parse(`{"a":1}`), options))
			require.NoError(t, ShowJSONIterator(listItems(nil, "1"), 0, options))
		})
		assert.Equal(t, "{\n  \"a\": 1\n}\n1\n", output.String())
		if isExplicit {
			assert.Equal(t, 2, strings.Count(warning, "printed as JSON"))
		} else {
			assert.Empty(t, warning)
		}
	}
}

func TestPrintsAListItemByItem(t *testing.T) {
	clearColorSettings(t)
	items := []string{`{"id":"a"}`, `{"id":"b"}`}
	for format, want := range map[string]string{
		"json": "{\n  \"id\": \"a\"\n}\n{\n  \"id\": \"b\"\n}\n", "jsonl": "{\"id\":\"a\"}\n{\"id\":\"b\"}\n",
		"yaml": "id: a\n---\nid: b\n",
	} {
		var output bytes.Buffer
		require.NoError(t, ShowJSONIterator(listItems(nil, items...), 0, DisplayOptions{Format: format, Output: &output}))
		assert.Equal(t, want, output.String(), format)
	}
	var output bytes.Buffer
	require.NoError(t, ShowJSONIterator(listItems(nil, items...), 0,
		DisplayOptions{Transform: "id", RawOutput: true, Output: &output}))
	assert.Equal(t, "a\nb\n", output.String())
}

func TestStopsAtMaxItems(t *testing.T) {
	clearColorSettings(t)
	asked := 0
	var output bytes.Buffer
	require.NoError(t, ShowJSONIterator(endlessItems(&asked), 3, DisplayOptions{Format: "jsonl", Output: &output}))
	assert.Equal(t, 3, strings.Count(output.String(), "\n"))
	assert.Equal(t, 3, asked, "no item after the last one is fetched")
}

func TestAListErrorKeepsWhatWasPrinted(t *testing.T) {
	clearColorSettings(t)
	var output bytes.Buffer
	err := ShowJSONIterator(listItems(assert.AnError, "1", "2"), 0, DisplayOptions{Output: &output})
	assert.ErrorIs(t, err, assert.AnError)
	assert.Equal(t, "1\n2\n", output.String())

	// The connection to the API may break too, and that is a failure.
	assert.Error(t, ShowJSONIterator(listItems(io.ErrClosedPipe, "1"), 0, DisplayOptions{Output: io.Discard}))
}

func TestPrintsEachEventAsALineWhenItArrives(t *testing.T) {
	clearColorSettings(t)
	var output bytes.Buffer
	events := func(yield func(gjson.Result, error) bool) {
		for index := range 3 {
			assert.Equal(t, index, strings.Count(output.String(), "\n"), "the event before is printed already")
			if !yield(gjson.Parse(`{"n": `+strconv.Itoa(index)+`}`), nil) {
				return
			}
		}
	}
	require.NoError(t, ShowJSONStream(events, DisplayOptions{Format: "yaml", Output: &output}))
	assert.Equal(t, "{\"n\":0}\n{\"n\":1}\n{\"n\":2}\n", output.String())
}

func TestHonoursNOCOLORBeforeFORCECOLOR(t *testing.T) {
	clearColorSettings(t)
	assert.True(t, wantsColor(true))
	assert.False(t, wantsColor(false))
	t.Setenv("FORCE_COLOR", "1")
	assert.True(t, wantsColor(false))
	assert.Contains(t, show(t, `{"a":1}`, DisplayOptions{}), "\x1b[")
	t.Setenv("NO_COLOR", "1")
	assert.False(t, wantsColor(true))
	assert.NotContains(t, show(t, `{"a":1}`, DisplayOptions{}), "\x1b[")
	t.Setenv("NO_COLOR", "")
	t.Setenv("FORCE_COLOR", "0")
	assert.False(t, wantsColor(true))
	t.Setenv("FORCE_COLOR", "")
	t.Setenv("TERM", "dumb")
	assert.False(t, wantsColor(true))
}

// TestForcedColourChangesNoTextForAFile forces colours into a file, as many CI systems do, and expects the text
// that is there without them.
func TestForcedColourChangesNoTextForAFile(t *testing.T) {
	clearColorSettings(t)
	const value = "{\r\n" + `"content":"a,b\r\nc,d\r\n"` + "\r\n}"
	tests := map[string]struct {
		options DisplayOptions
		want    string
	}{
		"json":   {DisplayOptions{Format: "json"}, "{\n  " + `"content": "a,b\r\nc,d\r\n"` + "\n}\n"},
		"jsonl":  {DisplayOptions{Format: "jsonl"}, `{"content":"a,b\r\nc,d\r\n"}` + "\n"},
		"raw":    {DisplayOptions{Format: "raw"}, value + "\n"},
		"yaml":   {DisplayOptions{Format: "yaml"}, `content: "a,b\r\nc,d\r\n"` + "\n"},
		"a text": {DisplayOptions{Transform: "content", RawOutput: true}, "a,b\r\nc,d\r\n\n"},
	}
	for name, test := range tests {
		t.Setenv("FORCE_COLOR", "")
		assert.Equal(t, test.want, show(t, value, test.options), name)
		t.Setenv("FORCE_COLOR", "1")
		assert.Equal(t, test.want, colorCode.ReplaceAllString(show(t, value, test.options), ""), name)
	}
}

// hostile holds what a terminal acts on: an escape sequence, its one-character form, a bell, a return, a delete
// and a change of text direction.
const hostile = "a\x1b]0;x\x07b\u009b2Jc\rd\x7fe\u202ef"

func TestATerminalNeverGetsControlCharactersFromTheAPI(t *testing.T) {
	clearColorSettings(t)
	terminal := screen{isTerminal: true}
	isControl := func(char rune) bool { return char != '\n' && unicode.IsControl(char) || char == '\u202e' }
	// JSON lets a text hold the last three of these as they are, and any of them as an escape.
	const valid = `{"t":"b` + "\u009b2J\x7f\u202e" + `","u":"\u001b]0;x\u0007\r"}`
	value := gjson.Result{Type: gjson.JSON, Raw: valid}
	text := gjson.Result{Type: gjson.String, Str: hostile + "\x1b[2J", Raw: `"x"`}
	for _, options := range []DisplayOptions{
		{Format: "json"}, {Format: "jsonl"}, {Format: "raw"}, {Format: "yaml"}, {Format: "pretty"}, {RawOutput: true},
	} {
		shown := value
		if options.RawOutput {
			shown = text
		}
		safe, err := formatValue(shown, options, terminal)
		require.NoError(t, err)
		assert.False(t, strings.ContainsFunc(safe, isControl), "%v: %q", options, safe)
		// YAML has a shorter escape of its own.
		assert.Regexp(t, `\\u009b|\\x9B`, safe, "%v", options)
	}
	// A body that is not valid JSON is still safe, or an error.
	for _, format := range []string{"json", "jsonl", "raw", "yaml", "pretty"} {
		broken := gjson.Result{Type: gjson.JSON, Raw: `{"t":"` + hostile + `"}`}
		safe, err := formatValue(broken, DisplayOptions{Format: format}, terminal)
		assert.Equal(t, format == "yaml", err != nil, format)
		assert.False(t, strings.ContainsFunc(safe, isControl), format)
	}

	plain, err := formatValue(text, DisplayOptions{RawOutput: true}, screen{})
	require.NoError(t, err)
	assert.Equal(t, hostile+"\x1b[2J\n", plain, "a file or a program gets the text as sent")
}

func TestShowTextEndsItsLine(t *testing.T) {
	var output bytes.Buffer
	require.NoError(t, ShowText(&output, "a"))
	require.NoError(t, ShowText(&output, "b\n"))
	assert.Equal(t, "a\nb\n", output.String())
}

func TestShowSentTextPrintsABodyAsItWasSent(t *testing.T) {
	for _, body := range []string{"oops", "<html>\r\n<b>502 Bad Gateway</b>\r\n</html>", "502 Bad Gateway", "a\n\nb"} {
		var output bytes.Buffer
		require.NoError(t, ShowSentText(&output, []byte(body)))
		assert.Equal(t, body+"\n", output.String())
	}
	var output bytes.Buffer
	require.NoError(t, ShowSentText(&output, nil))
	assert.Empty(t, output.String(), "no body prints no line")
}

func TestShowSentTextCutsAVeryLongBody(t *testing.T) {
	var whole bytes.Buffer
	require.NoError(t, ShowSentText(&whole, bytes.Repeat([]byte("a"), sentTextLimit)))
	assert.Equal(t, strings.Repeat("a", sentTextLimit)+"\n", whole.String())

	// The last character that fits takes two bytes, and the limit is between them.
	var cut bytes.Buffer
	body := strings.Repeat("a", sentTextLimit-1) + strings.Repeat("é", 500)
	require.NoError(t, ShowSentText(&cut, []byte(body)))
	assert.Equal(t, strings.Repeat("a", sentTextLimit-1)+fmt.Sprintf(
		"\n[cut: this body is %d bytes long, and only its first %d are shown]\n", len(body), sentTextLimit-1), cut.String())
}

// usePager makes this test binary the pager.
func usePager(t *testing.T, limit int) {
	t.Helper()
	binary, err := os.Executable()
	require.NoError(t, err)
	t.Setenv("PAGER", binary)
	t.Setenv("CMDUTIL_TEST_ROLE", "pager")
	t.Setenv("CMDUTIL_TEST_LIMIT", strconv.Itoa(limit))
}

func TestALongListContinuesInThePager(t *testing.T) {
	clearColorSettings(t)
	usePager(t, 0)
	terminal := screen{isTerminal: true, width: 80, height: pagerMargin + 2}

	var short bytes.Buffer
	require.NoError(t, showItems(listItems(nil, "1", "2"), DisplayOptions{Output: &short}, terminal))
	assert.Equal(t, "1\n2\n", short.String(), "a list that fits is printed once")

	var long bytes.Buffer
	require.NoError(t, showItems(listItems(nil, "1", "2", "3", "4"), DisplayOptions{Output: &long}, terminal))
	assert.Equal(t, "1\n2\n"+"1\n2\n3\n4\n", long.String(), "the pager gets the whole list")

	var failed bytes.Buffer
	err := showItems(listItems(assert.AnError, "1", "2", "3"), DisplayOptions{Output: &failed}, terminal)
	assert.ErrorIs(t, err, assert.AnError, "the error is returned after the pager closes")

	// This pager shows one byte only, so it would be noticed.
	t.Setenv("CMDUTIL_TEST_LIMIT", "1")
	var piped bytes.Buffer
	require.NoError(t, ShowJSONIterator(listItems(nil, "1", "2", "3"), 0, DisplayOptions{Output: &piped}))
	assert.Equal(t, "1\n2\n3\n", piped.String(), "no pager without a terminal")
}

func TestLeavingThePagerEndsTheList(t *testing.T) {
	clearColorSettings(t)
	usePager(t, 4)
	asked := 0
	var output bytes.Buffer
	terminal := screen{isTerminal: true, width: 80, height: pagerMargin + 1}
	require.NoError(t, showItems(endlessItems(&asked), DisplayOptions{Format: "jsonl", Output: &output}, terminal))
	assert.Less(t, asked, 1_000_000)
}

func TestAPagerThatFailsIsAnError(t *testing.T) {
	clearColorSettings(t)
	usePager(t, 0)
	t.Setenv("CMDUTIL_TEST_ROLE", "broken pager")
	terminal := screen{isTerminal: true, width: 80, height: pagerMargin + 1}
	for _, failure := range []error{nil, assert.AnError} {
		err := showItems(listItems(failure, "1", "2", "3"), DisplayOptions{Output: io.Discard}, terminal)
		assert.ErrorContains(t, err, "the list may be cut short")
		assert.ErrorContains(t, err, "exit status 3")
		if failure != nil {
			assert.ErrorIs(t, err, failure)
		}
	}
}

func TestPrintsOnWithoutAPager(t *testing.T) {
	clearColorSettings(t)
	terminal := screen{isTerminal: true, width: 80, height: pagerMargin + 1}
	for _, setting := range []string{"", "no-such-pager --option"} {
		t.Setenv("PAGER", setting)
		var output bytes.Buffer
		require.NoError(t, showItems(listItems(nil, "1", "2", "3"), DisplayOptions{Output: &output}, terminal))
		assert.Equal(t, "1\n2\n3\n", output.String(), setting)
	}
}

func TestCountsTheRowsOfWrappedAndColouredLines(t *testing.T) {
	assert.Equal(t, 1, countRows("12345\n", 5))
	assert.Equal(t, 3, countRows("123456\n\n", 5))
	assert.Equal(t, 1, countRows("\x1b[1;32m12345\x1b[0m\n", 5))
	assert.Equal(t, 2, countRows("123456\n1", 0))
}

func TestAReaderThatGoesAwayEndsTheOutputQuietly(t *testing.T) {
	binary, err := os.Executable()
	require.NoError(t, err)
	command := exec.Command(binary)
	command.Env = append(os.Environ(), "CMDUTIL_TEST_ROLE=endless")
	var complaints bytes.Buffer
	command.Stderr = &complaints
	output, err := command.StdoutPipe()
	require.NoError(t, err)
	require.NoError(t, command.Start())
	_, err = io.ReadFull(output, make([]byte, 8))
	require.NoError(t, err)
	require.NoError(t, output.Close())
	err = command.Wait()
	assert.Empty(t, complaints.String())
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		assert.Equal(t, -1, exit.ExitCode(), "Unix ends the process by its signal, as it does cat")
	}
}

// binaryResponse is a response with a body, whose server suggests a file name.
func binaryResponse(body io.Reader) *http.Response {
	return &http.Response{
		Header: http.Header{"Content-Disposition": {`attachment; filename="../../evil.sh"`}}, Body: io.NopCloser(body),
	}
}

func TestSavesABinaryResponseWhereTheUserSays(t *testing.T) {
	folder := t.TempDir()
	t.Chdir(folder)
	path := filepath.Join(folder, "out.bin")
	var stdout bytes.Buffer
	require.NoError(t, writeBinaryResponse(binaryResponse(strings.NewReader("\x00raw")), &stdout, path))
	saved, err := os.ReadFile(path)
	require.NoError(t, err)
	assert.Equal(t, "\x00raw", string(saved))
	assert.Empty(t, stdout.String())

	for _, target := range []string{"", "-"} {
		stdout.Reset()
		require.NoError(t, writeBinaryResponse(binaryResponse(strings.NewReader("\x00raw")), &stdout, target))
		assert.Equal(t, "\x00raw", stdout.String(), "piped output is the body itself")
	}
	entries, err := os.ReadDir(folder)
	require.NoError(t, err)
	assert.Len(t, entries, 1, "the server's file name is not used")

	broken := io.MultiReader(strings.NewReader("part"), failingReader{})
	assert.ErrorContains(t, writeBinaryResponse(binaryResponse(broken), &stdout, path), "was not saved")
	saved, err = os.ReadFile(path)
	require.NoError(t, err)
	assert.Equal(t, "\x00raw", string(saved), "the file that was there stays")
	entries, err = os.ReadDir(folder)
	require.NoError(t, err)
	assert.Len(t, entries, 1, "nothing is left of the body")
	assert.Error(t, writeBinaryResponse(binaryResponse(strings.NewReader("x")), &stdout, folder))
}

func TestOutputToADeviceIsWrittenToIt(t *testing.T) {
	require.NoError(t, saveBody(strings.NewReader("a"), os.DevNull))
	assert.ErrorIs(t, saveBody(failingReader{}, os.DevNull), assert.AnError)
	assert.Error(t, saveBody(strings.NewReader("a"), filepath.Join(t.TempDir(), "missing", "x")))
}

// playStalledDownload saves a body whose end does not arrive.
func playStalledDownload() {
	reader, writer := io.Pipe()
	go func() {
		_, _ = writer.Write([]byte("part"))
		os.Stdout.WriteString("stalled\n")
	}()
	if err := saveBody(reader, os.Getenv("CMDUTIL_TEST_FILE")); err != nil {
		os.Exit(1)
	}
}

// failingReader always fails.
type failingReader struct{}

func (failingReader) Read([]byte) (int, error) { return 0, assert.AnError }

func TestATerminalGetsTextButNoBinaryData(t *testing.T) {
	terminal := screen{isTerminal: true}
	for _, body := range []string{"\x89PNG\r\n", "a\x00b", strings.Repeat("a", 32<<10-1) + "\xff\xff"} {
		var output bytes.Buffer
		err := showBody(strings.NewReader(body), &output, terminal)
		assert.ErrorContains(t, err, "--output -")
		assert.Empty(t, output.String())
	}
	// A two-byte letter lies across the first read.
	text := strings.Repeat("a", 32<<10-1) + "\u00e9\x1b[2J"
	var output bytes.Buffer
	require.NoError(t, showBody(strings.NewReader(text), &output, terminal))
	assert.Equal(t, strings.Repeat("a", 32<<10-1)+"\u00e9\\u001b[2J", output.String())
	// So does the end of a Windows line.
	text = strings.Repeat("a", 32<<10-1) + "\r\nb\rc\r"
	output.Reset()
	require.NoError(t, showBody(strings.NewReader(text), &output, terminal))
	assert.Equal(t, strings.Repeat("a", 32<<10-1)+"\r\nb\\u000dc\\u000d", output.String())
}

// TestAGitBashWindowOnlyGetsSafeText has the output of a terminal's window that looks like a pipe to a program.
func TestAGitBashWindowOnlyGetsSafeText(t *testing.T) {
	window := screen{isPipedTerminal: true}
	assert.Equal(t, "\\u001b[2J", window.protect("\x1b[2J"))
	assert.False(t, window.canExplore(DisplayOptions{Format: "explore", Output: os.Stdout}))
	text, err := formatValue(gjson.Parse(`"\u001b[2J"`), DisplayOptions{RawOutput: true}, window)
	require.NoError(t, err)
	assert.Equal(t, "\\u001b[2J\n", text)
}

func TestValidateBaseURL(t *testing.T) {
	for _, valid := range []string{"https://api.example", "http://localhost:8080/v1", "HTTPS://a"} {
		assert.NoError(t, ValidateBaseURL(valid, "--base-url"), valid)
	}
	for value, want := range map[string]string{
		"api.example": "missing a scheme", "": "missing a scheme", "localhost:8080": "missing a scheme",
		"ftp://a": "must start with", "https://": "not a valid URL", "https://u:hunter2@a b": "not a valid URL",
		"u:hunter2@a": "missing a scheme",
	} {
		err := ValidateBaseURL(value, "ACME_BASE_URL")
		require.Error(t, err, value)
		assert.Contains(t, err.Error(), "ACME_BASE_URL")
		assert.Contains(t, err.Error(), want, value)
		assert.NotContains(t, err.Error(), "hunter2")
	}
}

func TestDefaultRequestOptions(t *testing.T) {
	describe := func(args ...string) option.Request {
		var described option.Request
		leaf := &cli.Command{
			Name: "create", Flags: []cli.Flag{&cli.StringFlag{Name: "base-url"}, &cli.StringFlag{Name: "stub-key"}},
			Action: func(_ context.Context, cmd *cli.Command) error {
				var err error
				described, err = option.Describe(getDefaultRequestOptions(cmd)...)
				return err
			},
		}
		root := &cli.Command{Name: "acme", Commands: []*cli.Command{leaf}, Flags: []cli.Flag{
			&cli.StringFlag{Name: "base-url"}, &cli.StringFlag{Name: "stub-key"},
		}}
		require.NoError(t, root.Run(context.Background(), append([]string{"acme"}, args...)))
		return described
	}

	bare := describe("create")
	assert.Equal(t, http.Header{
		"User-Agent": {"Stub/CLI 1.2.3"}, "X-Stainless-Lang": {"cli"}, "X-Stainless-Runtime": {"cli"},
		"X-Stainless-Package-Version": {"1.2.3"}, "X-Stainless-Cli-Command": {"acme create"},
	}, bare.Header)
	assert.Empty(t, bare.BaseURL)

	full := describe("--base-url", "https://a", "--stub-key", "k", "create", "--base-url", "own", "--stub-key", "own")
	assert.Equal(t, "https://a", full.BaseURL, "a command's own flag of the same name is not the global one")
	assert.Equal(t, "k", full.Header.Get("X-Stub-Key"))

	sendsStainlessHeaders = false
	defer func() { sendsStainlessHeaders = true }()
	assert.Equal(t, http.Header{"User-Agent": {"Stub/CLI 1.2.3"}}, describe("create").Header)
}
