package cmd

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"iter"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"stainlex.invalid/runtime/option"

	"github.com/charmbracelet/x/term"
	"github.com/itchyny/json2yaml"
	"github.com/tidwall/gjson"
	"github.com/tidwall/pretty"
	"github.com/urfave/cli/v3"
)

// OutputFormats are the values --format and --format-error take.
var OutputFormats = []string{"auto", "explore", "json", "jsonl", "pretty", "raw", "yaml"}

// DisplayOptions say how a response is printed.
type DisplayOptions struct {
	Format           string    // one of OutputFormats
	IsFormatExplicit bool      // whether the user asked for the format, rather than getting a default
	Output           io.Writer // where to print, such as os.Stdout
	RawOutput        bool      // whether a text is printed without its quotes
	Transform        string    // a GJSON path applied to the response, or to each item of a list
}

// The interactive viewers, which open only on a terminal. While one is nil, JSON is printed instead.
var (
	// exploreValue lets the user browse one response.
	exploreValue func(value gjson.Result) error
	// exploreItems lets the user browse a list, whose items are fetched as they are needed.
	exploreItems func(items iter.Seq2[gjson.Result, error]) error
	// renderPretty lays a value out for reading, in the width of the terminal, or 0 when there is none.
	renderPretty func(value gjson.Result, width int, isColored bool) string
)

// ValidateBaseURL checks the address requests are sent to. source names where it was given, for the error,
// which leaves the address out because it may hold a password.
func ValidateBaseURL(value string, source string) error {
	scheme, _, hasScheme := strings.Cut(value, "://")
	if !hasScheme {
		return fmt.Errorf("%s is missing a scheme: it must start with https:// or http://", source)
	}
	if !strings.EqualFold(scheme, "https") && !strings.EqualFold(scheme, "http") {
		return fmt.Errorf("%s must start with https:// or http://", source)
	}
	if address, err := url.Parse(value); err != nil || address.Host == "" {
		return fmt.Errorf("%s is not a valid URL", source)
	}
	return nil
}

// getDefaultRequestOptions returns the options of every request a command makes: the CLI's own headers, then
// what the global flags set.
func getDefaultRequestOptions(cmd *cli.Command) []option.RequestOption {
	root := cmd.Root()
	options := []option.RequestOption{option.WithHeader("User-Agent", clientName+"/CLI "+Version)}
	if sendsStainlessHeaders {
		options = append(options,
			option.WithHeader("X-Stainless-Lang", "cli"),
			option.WithHeader("X-Stainless-Runtime", "cli"),
			option.WithHeader("X-Stainless-Package-Version", Version),
			option.WithHeader("X-Stainless-CLI-Command", cmd.FullName()),
		)
	}
	options = append(options, listClientOptions(root)...)
	if baseURL := root.String("base-url"); baseURL != "" {
		options = append(options, option.WithBaseURL(baseURL))
	}
	return options
}

// ShowJSON prints one response.
func ShowJSON(result gjson.Result, options DisplayOptions) error {
	target := describeScreen(options.Output)
	if target.canExplore(options, exploreValue != nil) {
		return exploreValue(transform(result, options.Transform))
	}
	text, err := formatValue(result, options, target)
	if err != nil {
		return err
	}
	return ignoreClosedReader(writeText(options.Output, text))
}

// ShowJSONIterator prints the items of a list as they arrive, one after another, and stops after maxItems,
// or at the end when maxItems is 0. No item after the last one is fetched. On a terminal, a list longer than
// the screen continues in the user's pager.
func ShowJSONIterator(items iter.Seq2[gjson.Result, error], maxItems int64, options DisplayOptions) error {
	target := describeScreen(options.Output)
	items = limitItems(items, maxItems)
	if target.canExplore(options, exploreItems != nil) {
		return exploreItems(transformItems(items, options.Transform))
	}
	return showItems(items, options, target)
}

// ShowJSONStream prints each event of a stream as one line of JSON, as soon as it arrives.
func ShowJSONStream(events iter.Seq2[gjson.Result, error], options DisplayOptions) error {
	options.Format = "jsonl"
	target := describeScreen(options.Output)
	// A pager would hold the events back.
	target.height = 0
	return showItems(events, options, target)
}

// ShowText prints a text that is not JSON, such as an error message, and ends its line. On a terminal, what
// the API put in it cannot control the terminal.
func ShowText(output io.Writer, text string) error {
	if describeScreen(output).isTerminal {
		text = escapeControls(text)
	}
	return ignoreClosedReader(writeText(output, strings.TrimSuffix(text, "\n")+"\n"))
}

// limitItems ends a list after maxItems items, without asking for the next one. It keeps the whole list when
// maxItems is not above 0.
func limitItems(items iter.Seq2[gjson.Result, error], maxItems int64) iter.Seq2[gjson.Result, error] {
	if maxItems <= 0 {
		return items
	}
	return func(yield func(gjson.Result, error) bool) {
		count := int64(0)
		for item, err := range items {
			count++
			if !yield(item, err) || count == maxItems {
				return
			}
		}
	}
}

// transformItems applies a GJSON path to each item of a list.
func transformItems(items iter.Seq2[gjson.Result, error], path string) iter.Seq2[gjson.Result, error] {
	return func(yield func(gjson.Result, error) bool) {
		for item, err := range items {
			if err == nil {
				item = transform(item, path)
			}
			if !yield(item, err) {
				return
			}
		}
	}
}

// transform applies a GJSON path to a value. A path that finds nothing gives null.
func transform(value gjson.Result, path string) gjson.Result {
	if path == "" {
		return value
	}
	if found := value.Get(path); found.Exists() {
		return found
	}
	return gjson.Parse("null")
}

// showItems prints items one by one. What was printed before an error stays, and the error is returned.
func showItems(items iter.Seq2[gjson.Result, error], options DisplayOptions, target screen) error {
	writer := &pagedWriter{output: options.Output, target: target}
	isFirst := true
	var failure error
	for item, err := range items {
		var text string
		if err == nil {
			text, err = formatValue(item, options, target)
		}
		if err != nil {
			failure = err
			break
		}
		if !isFirst && options.format() == "yaml" {
			text = "---\n" + text
		}
		isFirst = false
		if err := writer.write(text); err != nil {
			failure = ignoreClosedReader(err)
			break
		}
	}
	writer.finish()
	return failure
}

// format returns the format in lower case, with the defaults and what cannot be shown resolved.
func (o DisplayOptions) format() string {
	switch format := strings.ToLower(o.Format); format {
	case "", "auto", "explore":
		return "json"
	default:
		return format
	}
}

// formatValue writes a value in the format asked for, with a line end.
func formatValue(value gjson.Result, options DisplayOptions, target screen) (string, error) {
	value = transform(value, options.Transform)
	if options.RawOutput && value.Type == gjson.String {
		return target.protect(value.String()) + "\n", nil
	}
	source := value.Raw
	if source == "" {
		source = "null"
	}
	format := options.format()
	switch format {
	case "raw":
		return target.protect(source) + "\n", nil
	case "yaml":
		var text strings.Builder
		if err := json2yaml.Convert(&text, strings.NewReader(source)); err != nil {
			return "", fmt.Errorf("the response cannot be written as YAML: %w", err)
		}
		return strings.TrimSuffix(target.protect(text.String()), "\n") + "\n", nil
	case "pretty":
		if renderPretty != nil {
			safe := gjson.Parse(target.protect(source))
			return strings.TrimSuffix(renderPretty(safe, target.width, target.isColored), "\n") + "\n", nil
		}
		format = "json"
	}
	text := []byte(source)
	switch format {
	case "json":
		text = pretty.Pretty(text)
	case "jsonl":
		text = pretty.Ugly(text)
	default:
		return "", fmt.Errorf("format %q is not one of: %s", options.Format, strings.Join(OutputFormats, ", "))
	}
	text = []byte(target.protect(string(bytes.TrimSpace(text))))
	if target.isColored {
		text = pretty.Color(text, nil)
	}
	return string(text) + "\n", nil
}

// screen is what is known of the place output goes to.
type screen struct {
	isTerminal bool
	isColored  bool
	width      int // in columns, 0 when unknown
	height     int // in lines, 0 when unknown
}

// describeScreen finds out where an output goes.
func describeScreen(output io.Writer) screen {
	file, isFile := output.(*os.File)
	target := screen{isTerminal: isFile && term.IsTerminal(file.Fd())}
	if target.isTerminal {
		if width, height, err := term.GetSize(file.Fd()); err == nil {
			target.width, target.height = width, height
		}
	}
	target.isColored = wantsColor(target.isTerminal) && (!target.isTerminal || enableColor(file))
	return target
}

// wantsColor tells whether to colour output. NO_COLOR decides first, then FORCE_COLOR; else only a terminal
// that can show colours gets them.
func wantsColor(isTerminal bool) bool {
	if os.Getenv("NO_COLOR") != "" {
		return false
	}
	switch os.Getenv("FORCE_COLOR") {
	case "":
		return isTerminal && os.Getenv("TERM") != "dumb"
	case "0", "false":
		return false
	}
	return true
}

// canExplore tells whether to open a viewer. When the user asked for it and it cannot open, a warning says
// what is printed instead.
func (s screen) canExplore(options DisplayOptions, hasViewer bool) bool {
	if !strings.EqualFold(options.Format, "explore") {
		return false
	}
	if hasViewer && s.isTerminal && term.IsTerminal(os.Stdin.Fd()) {
		return true
	}
	if options.IsFormatExplicit {
		fmt.Fprintln(os.Stderr, "The explorer cannot open here, so the response is printed as JSON.")
	}
	return false
}

// protect returns text that is safe to print here. Text for a file or another program stays as it is.
func (s screen) protect(text string) string {
	if s.isTerminal || s.isColored {
		return escapeControls(text)
	}
	return text
}

// escapeControls writes each character that could control a terminal as its JSON escape, such as \u001b, so
// that text from an API cannot move the cursor, change the window or reorder what is read. Line ends and tabs
// stay.
func escapeControls(text string) string {
	if utf8.ValidString(text) && !strings.ContainsFunc(text, isControl) {
		return text
	}
	var safe strings.Builder
	for _, char := range text {
		if isControl(char) {
			fmt.Fprintf(&safe, `\u%04x`, char)
		} else {
			// A byte that is not UTF-8 arrives here as the replacement character.
			safe.WriteRune(char)
		}
	}
	return safe.String()
}

// isControl tells whether a character controls a terminal, or changes the direction text is shown in.
func isControl(char rune) bool {
	if char == '\n' || char == '\t' {
		return false
	}
	return unicode.IsControl(char) || char >= '\u202a' && char <= '\u202e' || char >= '\u2066' && char <= '\u2069'
}

// writeText writes a text.
func writeText(output io.Writer, text string) error {
	_, err := io.WriteString(output, text)
	return err
}

// ignoreClosedReader drops the error of writing to a program that has stopped reading, as `head` does: that
// is how the user ends the output, not a failure.
func ignoreClosedReader(err error) error {
	if isClosedReader(err) {
		return nil
	}
	return err
}

// pagerMargin is how many lines of the screen the shell's prompt and the command itself may take.
const pagerMargin = 3

// pagedWriter prints text to a terminal until it fills the screen, and then opens the user's pager on all of
// it. Anywhere else it only prints.
type pagedWriter struct {
	output io.Writer
	target screen
	shown  strings.Builder // what is on the screen so far
	rows   int             // how many rows that takes
	pager  *pager
	isFull bool // whether the screen was filled, so no pager is started again
}

// write prints a text, or passes it to the pager.
func (w *pagedWriter) write(text string) error {
	if w.pager != nil {
		return writeText(w.pager.input, text)
	}
	if w.target.isTerminal && w.target.height > pagerMargin && !w.isFull {
		w.rows += countRows(text, w.target.width)
		w.shown.WriteString(text)
		if w.rows > w.target.height-pagerMargin {
			w.isFull = true
			if w.pager = startPager(w.output); w.pager != nil {
				return writeText(w.pager.input, w.shown.String())
			}
		}
	}
	return writeText(w.output, text)
}

// finish waits until the user leaves the pager.
func (w *pagedWriter) finish() {
	if w.pager != nil {
		w.pager.wait()
	}
}

// colorCode matches a code that sets a colour, which takes no room on the screen.
var colorCode = regexp.MustCompile(`\x1b\[[0-9;]*m`)

// countRows counts the rows of a terminal a text takes, with long lines wrapped.
func countRows(text string, width int) int {
	rows := 0
	for line := range strings.Lines(colorCode.ReplaceAllString(text, "")) {
		rows++
		if width > 0 {
			rows += max(0, utf8.RuneCountInString(strings.TrimSuffix(line, "\n"))-1) / width
		}
	}
	return rows
}

// pager is a running pager.
type pager struct {
	command    *exec.Cmd
	input      io.WriteCloser
	interrupts chan os.Signal
}

// startPager starts the pager PAGER names, `less` by default. It returns nil when PAGER is empty or the pager
// cannot start.
func startPager(output io.Writer) *pager {
	setting, isSet := os.LookupEnv("PAGER")
	if !isSet {
		setting = "less"
	}
	if strings.TrimSpace(setting) == "" {
		return nil
	}
	// The setting is a program's path, which may have spaces, or a program with its options.
	words := []string{setting}
	if _, err := exec.LookPath(setting); err != nil {
		words = strings.Fields(setting)
	}
	command := exec.Command(words[0], words[1:]...)
	command.Stdout, command.Stderr = output, os.Stderr
	if _, isSet := os.LookupEnv("LESS"); !isSet {
		// Lets less show the colours.
		command.Env = append(os.Environ(), "LESS=R")
	}
	input, err := command.StdinPipe()
	if err != nil {
		return nil
	}
	// Ctrl+C belongs to the pager, which must not be left behind on the terminal.
	interrupts := make(chan os.Signal, 1)
	signal.Notify(interrupts, os.Interrupt)
	if err := command.Start(); err != nil {
		signal.Stop(interrupts)
		return nil
	}
	return &pager{command: command, input: input, interrupts: interrupts}
}

// wait ends the pager's input and waits until the user closes it.
func (p *pager) wait() {
	_ = p.input.Close()
	// How the pager ends says nothing about the command.
	_ = p.command.Wait()
	signal.Stop(p.interrupts)
}

// writeBinaryResponse writes a response's body to the file at path, or to stdout when path is `-`. Without a
// path it also goes to stdout, except that a terminal shows only text, and never binary data. The name a server
// suggests for the file is never used.
func writeBinaryResponse(response *http.Response, stdout io.Writer, path string) error {
	defer response.Body.Close()
	if path != "" && path != "-" {
		return saveBody(response.Body, path)
	}
	target := describeScreen(stdout)
	if path == "-" || !target.isTerminal {
		_, err := io.Copy(stdout, response.Body)
		return ignoreClosedReader(err)
	}
	return showBody(response.Body, stdout, target)
}

// saveBody writes a body to a file.
func saveBody(body io.Reader, path string) error {
	file, err := os.Create(path)
	if err != nil {
		return err
	}
	_, err = io.Copy(file, body)
	if err := errors.Join(err, file.Close()); err != nil {
		return fmt.Errorf("%s is incomplete: %w", path, err)
	}
	return nil
}

// showBody prints a body on a terminal while it is text, and refuses one that is binary.
func showBody(body io.Reader, stdout io.Writer, target screen) error {
	buffer := make([]byte, 32<<10)
	kept := 0
	for {
		count, err := io.ReadFull(body, buffer[kept:])
		isEnd := errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF)
		if err != nil && !isEnd {
			return err
		}
		chunk := buffer[:kept+count]
		whole := chunk
		if !isEnd {
			whole = chunk[:lastWholeCharacter(chunk)]
		}
		if !utf8.Valid(whole) || bytes.IndexByte(whole, 0) >= 0 {
			return errors.New("the response is binary, which could garble the terminal: " +
				"save it with --output <file>, or print it anyway with --output -")
		}
		if err := writeText(stdout, target.protect(string(whole))); err != nil {
			return ignoreClosedReader(err)
		}
		if isEnd {
			return nil
		}
		kept = copy(buffer, chunk[len(whole):])
	}
}

// lastWholeCharacter returns where the last character that a chunk may have split starts, or the chunk's
// length.
func lastWholeCharacter(chunk []byte) int {
	for index := len(chunk) - 1; index >= max(0, len(chunk)-utf8.UTFMax); index-- {
		if utf8.RuneStart(chunk[index]) {
			if !utf8.FullRune(chunk[index:]) {
				return index
			}
			break
		}
	}
	return len(chunk)
}
