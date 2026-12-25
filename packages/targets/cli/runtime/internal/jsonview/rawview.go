package jsonview

import "strings"

// rawView shows a text over the whole screen, its lines wrapped. Lines are measured as the user gets to them.
type rawView struct {
	text   string
	width  int
	starts []int // where each line measured so far starts in the text
	top    int   // the first line on the screen
}

// newRawView returns the view of a text.
func newRawView(text string, width int) *rawView {
	return &rawView{text: text, width: width, starts: []int{0}}
}

// resize returns the view in another width, at the same place in the text.
func (v *rawView) resize(width int) *rawView {
	resized := newRawView(v.text, width)
	for resized.hasLine(resized.top+1) && resized.starts[resized.top+1] <= v.starts[v.top] {
		resized.top++
	}
	return resized
}

// hasLine tells whether the text has a line at an index, measuring up to it.
func (v *rawView) hasLine(index int) bool {
	for len(v.starts) <= index {
		end := v.endOf(len(v.starts) - 1)
		for _, lineEnd := range []string{"\n", "\r\n"} {
			if strings.HasPrefix(v.text[end:], lineEnd) {
				end += len(lineEnd)
				break
			}
		}
		if end >= len(v.text) {
			return false
		}
		v.starts = append(v.starts, end)
	}
	return true
}

// endOf returns where a measured line ends in the text.
func (v *rawView) endOf(index int) int {
	start := v.starts[index]
	return start + measureLine(v.text[start:], v.width)
}

// scroll moves the view a number of lines, as far as there are lines.
func (v *rawView) scroll(count int) {
	target := max(0, v.top+count)
	if !v.hasLine(target) {
		target = len(v.starts) - 1
	}
	v.top = target
}

// appendLines appends the lines on a screen of a height.
func (v *rawView) appendLines(lines []string, height int) []string {
	for index := v.top; index < v.top+height && v.hasLine(index); index++ {
		lines = append(lines, showLine(v.text[v.starts[index]:v.endOf(index)]))
	}
	return lines
}
