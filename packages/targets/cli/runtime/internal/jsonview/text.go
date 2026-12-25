package jsonview

import (
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/mattn/go-runewidth"
)

// EscapeControls writes each character that could control a terminal as its JSON escape, such as \u001b, so
// that text from an API cannot move the cursor, change the window or reorder what is read. Tabs and line ends stay,
// those of Windows too.
func EscapeControls(text string) string {
	if utf8.ValidString(text) && !strings.ContainsFunc(text, isControl) {
		return text
	}
	var safe strings.Builder
	for index, char := range text {
		if isControl(char) && !strings.HasPrefix(text[index:], "\r\n") {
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

// measureLine returns how many bytes of a text fit in a number of columns, up to a line end, and at least one
// character. It reads no further, so it is quick on a text of any length.
func measureLine(text string, width int) int {
	columns := 0
	for index, char := range text {
		size := 1
		switch {
		case char == '\n', strings.HasPrefix(text[index:], "\r\n"):
			return index
		case char == '\t':
			size = len(shownTab)
		case isControl(char):
			size = len(`\u0000`)
		case char >= utf8.RuneSelf:
			size = runewidth.RuneWidth(char)
		}
		if columns += size; columns > width && index > 0 {
			return index
		}
	}
	return len(text)
}

// showLine returns a part of a line as it is safe to show, in the width measureLine gives it.
func showLine(line string) string {
	return strings.ReplaceAll(EscapeControls(line), "\t", shownTab)
}

// shownTab stands for a tab, whose width would depend on where it is.
const shownTab = "  "

// fitLine returns the start of a text that fits in one line, with an ellipsis when it goes on.
func fitLine(text string, width int) string {
	length := measureLine(text, width)
	if length == len(text) {
		return showLine(text)
	}
	return showLine(text[:measureLine(text, max(1, width-1))]) + "…"
}

// containsFold tells whether a text contains another, whatever the case of its letters.
func containsFold(text string, wanted string) bool {
	if wanted == "" {
		return false
	}
	lower, upper := strings.ToLower(wanted[:1])[0], strings.ToUpper(wanted[:1])[0]
	if wanted[0] >= utf8.RuneSelf {
		lower, upper = wanted[0], wanted[0]
	}
	// Where each case of the first letter is next, so that a rare one is not looked for again and again.
	nextLower, nextUpper := indexFrom(text, lower, 0), indexFrom(text, upper, 0)
	for {
		start := min(nextLower, nextUpper)
		if start+len(wanted) > len(text) {
			return false
		}
		if strings.EqualFold(text[start:start+len(wanted)], wanted) {
			return true
		}
		if nextLower == start {
			nextLower = indexFrom(text, lower, start+1)
		}
		if nextUpper == start {
			nextUpper = indexFrom(text, upper, start+1)
		}
	}
}

// indexFrom returns where a byte is next in a text, or the text's length.
func indexFrom(text string, char byte, start int) int {
	if index := strings.IndexByte(text[start:], char); index >= 0 {
		return start + index
	}
	return len(text)
}
