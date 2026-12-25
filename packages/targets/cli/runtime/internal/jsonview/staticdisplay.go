package jsonview

import (
	"strings"

	"github.com/mattn/go-runewidth"
	"github.com/muesli/reflow/wordwrap"
	"github.com/muesli/reflow/wrap"
	"github.com/tidwall/gjson"
	"github.com/tidwall/pretty"
)

const (
	// minTextWidth is how narrow a column of text gets before it stops following the indentation.
	minTextWidth = 20
	// maxDisplayDepth is how many levels are laid out; what is deeper is shown as JSON.
	maxDisplayDepth = 100
)

// The colours of a value laid out for reading.
const (
	keyColor    = "\x1b[36m"
	scalarColor = "\x1b[33m"
	noColor     = "\x1b[0m"
)

// RenderPretty lays a value out for reading: a line per property, its children indented under it, and texts
// without quotes, wrapped at the width when it is not 0. It is not JSON: a text may look like a number. Nothing
// of the value can control the terminal.
func RenderPretty(value gjson.Result, width int, isColored bool) string {
	display := &staticDisplay{width: width, isColored: isColored}
	display.write(value, "", 0)
	return display.text.String()
}

// IsTooDeep tells whether JSON is deeper than maxDisplayDepth. A format that indents each line by its depth would make
// it many times as long.
func IsTooDeep(raw string) bool { return isDeeper(raw, maxDisplayDepth) }

// IndentJSON returns JSON with a line for each value, or as it was sent when it is too deep.
func IndentJSON(raw string) string {
	if IsTooDeep(raw) {
		return raw
	}
	return string(pretty.Pretty([]byte(raw)))
}

// staticDisplay writes a value line by line.
type staticDisplay struct {
	text      strings.Builder
	width     int
	isColored bool
}

// write writes a value after what its line already has, and ends the line. indent starts its further lines.
func (d *staticDisplay) write(value gjson.Result, indent string, depth int) {
	switch {
	case hasRows(value, depth) && value.IsObject():
		d.writeProperties(value, indent, depth)
	case hasRows(value, depth):
		d.writeElements(value, indent, depth)
	case value.Type == gjson.String:
		d.text.WriteString(strings.ReplaceAll(d.wrap(readText(value), indent), "\n", "\n"+indent))
		d.text.WriteByte('\n')
	case value.Raw == "":
		d.text.WriteString(colorize(d.isColored, scalarColor, "null") + "\n")
	default:
		d.text.WriteString(colorize(d.isColored, scalarColor, EscapeControls(value.Raw)) + "\n")
	}
}

// lineEnds writes the line ends of a key as its JSON does.
var lineEnds = strings.NewReplacer("\r\n", `\r\n`, "\n", `\n`)

// writeProperties writes an object, a property a line. A value of several lines starts under its key.
func (d *staticDisplay) writeProperties(object gjson.Result, indent string, depth int) {
	inner := indent + "  "
	isFirst := true
	object.ForEach(func(key, value gjson.Result) bool {
		if !isFirst {
			d.text.WriteString(indent)
		}
		isFirst = false
		name := lineEnds.Replace(readText(key)) + ":"
		d.text.WriteString(colorize(d.isColored, keyColor, name))
		if hasRows(value, depth+1) || value.Type == gjson.String && !d.fits(readText(value), indent+name+" ") {
			d.text.WriteString("\n" + inner)
		} else {
			d.text.WriteByte(' ')
		}
		d.write(value, inner, depth+1)
		return true
	})
}

// writeElements writes an array, each element after a dash.
func (d *staticDisplay) writeElements(array gjson.Result, indent string, depth int) {
	isFirst := true
	array.ForEach(func(_, value gjson.Result) bool {
		if !isFirst {
			d.text.WriteString(indent)
		}
		isFirst = false
		d.text.WriteString("- ")
		d.write(value, indent+"  ", depth+1)
		return true
	})
}

// fits tells whether a text fits in what is left of its line.
func (d *staticDisplay) fits(text string, before string) bool {
	return !strings.Contains(text, "\n") && (d.width == 0 || runewidth.StringWidth(before+text) <= d.width)
}

// wrap breaks the lines of a text that do not fit after the indentation, between words where it can.
func (d *staticDisplay) wrap(text string, indent string) string {
	if d.width == 0 || d.fits(text, indent) {
		return text
	}
	limit := max(minTextWidth, d.width-len(indent))
	return wrap.String(wordwrap.String(text, limit), limit)
}

// colorize colours a text when the output has colours.
func colorize(isColored bool, code string, text string) string {
	if !isColored || text == "" {
		return text
	}
	return code + text + noColor
}

// readText returns a JSON string as text that is safe to show: its escapes may be of control characters.
func readText(value gjson.Result) string { return EscapeControls(value.String()) }

// hasRows tells whether a value is laid out over rows of its own.
func hasRows(value gjson.Result, depth int) bool {
	return value.Type == gjson.JSON && depth < maxDisplayDepth && !isEmptyContainer(value.Raw)
}

// isEmptyContainer tells whether the JSON of an object or an array has nothing in it.
func isEmptyContainer(raw string) bool {
	content := strings.TrimLeft(strings.TrimSpace(raw)[1:], " \t\r\n")
	return content == "" || content[0] == '}' || content[0] == ']'
}
