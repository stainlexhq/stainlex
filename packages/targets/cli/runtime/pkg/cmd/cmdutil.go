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
	"time"
	"unicode/utf8"

	"stainlex.invalid/cli/internal/jsonview"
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

// The viewers of a response.
var (
	// exploreValue lets the user browse one response. It opens only on a terminal.
	exploreValue = jsonview.ExploreValue
	// exploreItems lets the user browse a list, whose items are fetched as they are needed. It opens only on a
	// terminal.
	exploreItems = jsonview.ExploreItems
	// renderPretty lays a value out for reading, in the width of the terminal, or 0 when there is none.
	renderPretty = jsonview.RenderPretty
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
	if target.canExplore(options) {
		return exploreValue(transform(result, options.Transform), target.isColored)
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
	if target.canExplore(options) {
		return exploreItems(transformItems(items, options.Transform), target.isColored)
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
	text = describeScreen(output).protect(text)
	return ignoreClosedReader(writeText(output, strings.TrimSuffix(text, "\n")+"\n"))
}

// sentTextLimit is the most of a body that is not JSON that is printed, in bytes: an error page of a gateway
// can be far longer, and only its start says what happened.
const sentTextLimit = 8 << 10

// ShowSentText prints a body that is not JSON as it was sent, as [ShowText] does. A very long one is cut, with
// a note.
func ShowSentText(output io.Writer, body []byte) error {
	if len(body) == 0 {
		return nil
	}
	if len(body) <= sentTextLimit {
		return ShowText(output, string(body))
	}
	end := sentTextLimit
	for end > sentTextLimit-utf8.UTFMax && !utf8.RuneStart(body[end]) {
		end--
	}
	return ShowText(output, fmt.Sprintf("%s\n[cut: this body is %d bytes long, and only its first %d are shown]",
		body[:end], len(body), end))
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
	if err := writer.finish(); err != nil {
		return errors.Join(failure, err)
	}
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
		if jsonview.IsTooDeep(source) {
			return target.protect(toFlowYAML(source)) + "\n", nil
		}
		var text strings.Builder
		if err := json2yaml.Convert(&text, strings.NewReader(source)); err != nil {
			return "", fmt.Errorf("the response cannot be written as YAML: %w", err)
		}
		return strings.TrimSuffix(target.protect(text.String()), "\n") + "\n", nil
	case "pretty":
		text := renderPretty(gjson.Parse(source), target.width, target.isColored)
		return strings.TrimSuffix(text, "\n") + "\n", nil
	}
	text := []byte(source)
	switch format {
	case "json":
		text = []byte(jsonview.IndentJSON(source))
	case "jsonl":
		text = pretty.Ugly(text)
	default:
		return "", fmt.Errorf("format %q is not one of: %s", options.Format, strings.Join(OutputFormats, ", "))
	}
	text = bytes.TrimSpace(text)
	if !target.isColored {
		return target.protect(string(text)) + "\n", nil
	}
	// In JSON, an escape stands for the same character.
	return string(pretty.Color([]byte(jsonview.EscapeControls(string(text))), nil)) + "\n", nil
}

// jsonEscape matches an escape in a JSON text: a pair that stands for one character, half of such a pair, or another.
var jsonEscape = regexp.MustCompile(`\\(?:u[dD][89abAB][[:xdigit:]]{2}\\u[dD][c-fC-F][[:xdigit:]]{2}|u[dD][89a-fA-F][[:xdigit:]]{2}|.)`)

// toFlowYAML writes JSON on one line of YAML. YAML reads JSON as it is, except for the escapes of half characters.
func toFlowYAML(source string) string {
	return jsonEscape.ReplaceAllStringFunc(string(pretty.Ugly([]byte(source))), func(escape string) string {
		if len(escape) == len(`\u0000`) || len(escape) == len(`\u0000\u0000`) {
			// gjson gives half a character the replacement character, as other readers do.
			return gjson.Parse(`"` + escape + `"`).String()
		}
		return escape
	})
}

// screen is what is known of the place output goes to.
type screen struct {
	isTerminal bool
	// isPipedTerminal tells that a pipe leads to a terminal, as in Git Bash's own window. It gets safe text as a
	// terminal does, and otherwise what a pipe gets.
	isPipedTerminal bool

	isColored bool
	width     int // in columns, 0 when unknown
	height    int // in lines, 0 when unknown
}

// describeScreen finds out where an output goes.
func describeScreen(output io.Writer) screen {
	file, isFile := output.(*os.File)
	target := screen{isTerminal: isFile && term.IsTerminal(file.Fd())}
	target.isPipedTerminal = isFile && !target.isTerminal && isTerminalPipe(file)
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
func (s screen) canExplore(options DisplayOptions) bool {
	if !strings.EqualFold(options.Format, "explore") {
		return false
	}
	// It always draws on stdout, which an error message does not go to.
	if options.Output == io.Writer(os.Stdout) && s.isTerminal && term.IsTerminal(os.Stdin.Fd()) {
		return true
	}
	if options.IsFormatExplicit {
		fmt.Fprintln(os.Stderr, "The explorer cannot open here, so the response is printed as JSON.")
	}
	return false
}

// protect returns text that is safe to print here. Text for a file or another program stays as it is.
func (s screen) protect(text string) string {
	if s.isTerminal || s.isPipedTerminal {
		return jsonview.EscapeControls(text)
	}
	return text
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

// finish waits until the user leaves the pager, and returns an error when the pager failed.
func (w *pagedWriter) finish() error {
	if w.pager == nil {
		return nil
	}
	return w.pager.wait()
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
	input   io.WriteCloser
	ended   chan struct{} // closed when the pager has ended
	failure error         // why the pager failed, once it has ended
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
	started := &pager{input: input, ended: make(chan struct{})}
	go func() {
		defer close(started.ended)
		err := command.Wait()
		if err != nil && !isInterrupted(interrupts) {
			started.failure = fmt.Errorf("the pager %q failed, so the list may be cut short: %w", setting, err)
		}
		// The user may leave it while the next items are on their way: from now on, Ctrl+C ends the command.
		signal.Stop(interrupts)
	}()
	return started
}

// interruptTime is how much later than the pager's end the Ctrl+C that ended it may arrive here.
const interruptTime = 100 * time.Millisecond

// isInterrupted tells whether the user has pressed Ctrl+C, which some pagers end by.
func isInterrupted(interrupts <-chan os.Signal) bool {
	select {
	case <-interrupts:
		return true
	case <-time.After(interruptTime):
		return false
	}
}

// wait ends the pager's input and waits until the user closes it. It returns an error when the pager failed.
func (p *pager) wait() error {
	_ = p.input.Close()
	<-p.ended
	return p.failure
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
	if path == "-" || !target.isTerminal && !target.isPipedTerminal {
		_, err := io.Copy(stdout, response.Body)
		return ignoreClosedReader(err)
	}
	return showBody(response.Body, stdout, target)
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
// length. The end of a Windows line counts as one.
func lastWholeCharacter(chunk []byte) int {
	if bytes.HasSuffix(chunk, []byte{'\r'}) {
		return len(chunk) - 1
	}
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
