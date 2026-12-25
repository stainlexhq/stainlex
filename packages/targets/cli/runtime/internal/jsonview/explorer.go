// Package jsonview shows JSON on a terminal: as a tree to fold, search and print from, or laid out for reading.
package jsonview

import (
	"io"
	"iter"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/mattn/go-runewidth"
	"github.com/tidwall/gjson"
	"github.com/tidwall/pretty"
)

// The text under the tree.
const (
	treeHelp = "arrows move and fold · / search · n next · p print · r raw · q quit"
	rawHelp  = "arrows scroll · r back · p print · q quit"
)

// The looks of the tree, when it has colours. Without them it shows the same text.
const (
	cursorColor = "\x1b[7m"
	statusColor = "\x1b[2m"
)

// ExploreValue lets the user browse one value on the terminal, until they quit.
func ExploreValue(value gjson.Result, isColored bool) error {
	root := newNode(nil, 0, entry{raw: value.Raw})
	root.isOpen = root.isContainer
	return explore(newExplorer(root, isColored))
}

// ExploreItems lets the user browse the items of a list on the terminal, until they quit. Items are fetched
// when the user gets to them.
func ExploreItems(items iter.Seq2[gjson.Result, error], isColored bool) error {
	return explore(newListExplorer(items, isColored))
}

// explorer is the state of the explorer.
type explorer struct {
	root   *node
	top    *node // the first row on the screen
	cursor *node // the selected row, or nil in an empty list
	width  int
	height int // of the rows, without the status line

	isColored bool
	isDone    bool // whether the user quit

	isSearching bool   // whether the user is typing what to search for
	search      string // what to search for, as typed so far
	searching   *searching
	message     string   // what the last key found, until the next key
	raw         *rawView // the selected value as text, while that is shown

	next       func() (gjson.Result, error, bool) // fetches the next item of a list
	stop       func()                             // ends the list
	isFetching bool
	failure    error // what ended the list
	picked     *node // the value to print after the explorer closes

	waiting work // the part of a search to do next
}

// work is done beside the explorer. It delivers what it brings as calls, which the explorer then makes, so that it
// alone changes the tree and the screen.
type work func(deliver func(func()))

// newExplorer returns the explorer of a tree.
func newExplorer(root *node, isColored bool) *explorer {
	model := &explorer{root: root, width: 80, height: 23, isColored: isColored}
	if !root.isRemote {
		model.top, model.cursor = root, root
	}
	return model
}

// newListExplorer returns the explorer of a list.
func newListExplorer(items iter.Seq2[gjson.Result, error], isColored bool) *explorer {
	model := newExplorer(newList(), isColored)
	model.next, model.stop = iter.Pull2(items)
	return model
}

// finish prints the value the user picked, and ends the list.
func (m *explorer) finish(output io.Writer) error {
	// A fetch that still runs cannot be ended from here: it ends with the program.
	if m.stop != nil && !m.isFetching {
		m.stop()
	}
	if m.picked != nil {
		text := m.picked.raw + "\n"
		// Each line is indented by its depth, which would make a very deep value many times as long.
		if !isDeeper(text, maxDisplayDepth) {
			text = string(pretty.Pretty([]byte(text)))
		}
		if _, err := io.WriteString(output, EscapeControls(text)); err != nil {
			return err
		}
	}
	return m.failure
}

// press handles a key, named as decodeKeys names it.
func (m *explorer) press(key string) {
	m.message = ""
	wasSearching := m.stopSearch()
	switch {
	case wasSearching && key == "esc":
	case key == "ctrl+c":
		m.isDone = true
	case m.isSearching:
		m.handleSearchKey(key)
	case m.raw != nil:
		m.handleRawKey(key)
	default:
		m.handleKey(key)
	}
}

// resize fits the explorer to the terminal.
func (m *explorer) resize(width int, height int) {
	m.width, m.height = max(1, width), max(1, height-1)
	if m.raw != nil {
		m.raw = m.raw.resize(m.width)
	}
	m.follow(m.height / 2)
}

// needsItems tells whether the screen goes past the items fetched so far, and more may follow.
func (m *explorer) needsItems() bool {
	if !m.root.isRemote || m.root.isRead || m.isFetching {
		return false
	}
	row := m.top
	for count := 0; count < m.height && row != nil; count++ {
		row = row.following()
	}
	return row == nil
}

// nextWork returns what to do beside the explorer, or nil when there is nothing.
func (m *explorer) nextWork() work {
	if next := m.waiting; next != nil {
		m.waiting = nil
		return next
	}
	if !m.needsItems() {
		return nil
	}
	m.isFetching = true
	return m.fetch(m.height)
}

// fetch returns what fetches a number of items, and delivers each as it arrives. No other fetch may run meanwhile.
func (m *explorer) fetch(count int) work {
	next := m.next
	return func(deliver func(func())) {
		for range count {
			item, err, hasMore := next()
			if !hasMore || err != nil {
				deliver(func() { m.isFetching, m.root.isRead, m.failure = false, true, err })
				return
			}
			deliver(func() { m.addItem(item) })
		}
		deliver(func() { m.isFetching = false })
	}
}

// addItem adds an item to the list.
func (m *explorer) addItem(item gjson.Result) {
	added := newNode(m.root, len(m.root.children), entry{raw: item.Raw})
	m.root.children = append(m.root.children, added)
	if m.cursor == nil {
		m.top, m.cursor = added, added
	}
}

// handleKey handles a key in the tree.
func (m *explorer) handleKey(key string) {
	switch key {
	case "q", "esc":
		m.isDone = true
		return
	case "/":
		m.isSearching, m.search = true, ""
		return
	}
	if m.cursor == nil {
		return
	}
	switch key {
	case "up", "k":
		m.move((*node).preceding, 1, 0)
	case "down", "j":
		m.move((*node).following, 1, m.height-1)
	case "pgup", "ctrl+b":
		m.move((*node).preceding, m.height, 0)
	case "pgdown", "ctrl+f":
		m.move((*node).following, m.height, m.height-1)
	case "home", "g":
		m.cursor = m.root
		if m.root.isRemote {
			m.cursor = m.root.children[0]
		}
		m.follow(0)
	case "end", "G":
		m.cursor = m.root.lastRow()
		m.follow(m.height - 1)
	case "enter", " ":
		m.cursor.isOpen = !m.cursor.isOpen && m.cursor.isContainer
	case "right", "l":
		if m.cursor.isOpen {
			m.move((*node).following, 1, m.height-1)
		} else {
			m.cursor.isOpen = m.cursor.isContainer
		}
	case "left", "h":
		if !m.cursor.isOpen && m.cursor.parent != nil && !m.cursor.parent.isRemote {
			m.cursor = m.cursor.parent
			m.follow(0)
		} else {
			m.cursor.isOpen = false
		}
	case "n":
		m.find()
	case "r":
		m.raw = newRawView(m.cursor.raw, m.width)
	case "p":
		m.picked, m.isDone = m.cursor, true
	}
}

// handleSearchKey handles a key while the user types what to search for.
func (m *explorer) handleSearchKey(key string) {
	switch key {
	case "esc":
		m.isSearching = false
	case "enter":
		m.isSearching = false
		m.find()
	case "backspace":
		_, size := utf8.DecodeLastRuneInString(m.search)
		m.search = m.search[:len(m.search)-size]
	default:
		// The other keys with a name are not text.
		if utf8.RuneCountInString(key) == 1 {
			m.search += key
		}
	}
}

// handleRawKey handles a key while a value is shown as text.
func (m *explorer) handleRawKey(key string) {
	switch key {
	case "q":
		m.isDone = true
	case "r", "esc":
		m.raw = nil
	case "p":
		m.picked, m.isDone = m.cursor, true
	case "up", "k":
		m.raw.scroll(-1)
	case "down", "j":
		m.raw.scroll(1)
	case "pgup", "ctrl+b":
		m.raw.scroll(-m.height)
	case "pgdown", "ctrl+f":
		m.raw.scroll(m.height)
	case "home", "g":
		m.raw.top = 0
	case "end", "G":
		m.raw.scroll(len(m.raw.text))
	}
}

// move moves the cursor a number of rows. above is how many rows stay over it when it leaves the screen.
func (m *explorer) move(step func(*node) *node, count int, above int) {
	for ; count > 0; count-- {
		row := step(m.cursor)
		if row == nil {
			break
		}
		m.cursor = row
	}
	m.follow(above)
}

// follow scrolls to the cursor when it is not on the screen, with a number of rows above it.
func (m *explorer) follow(above int) {
	row := m.top
	for count := 0; count < m.height && row != nil; count++ {
		if row == m.cursor {
			return
		}
		row = row.following()
	}
	m.top = m.cursor
	for ; above > 0 && m.top != nil; above-- {
		row := m.top.preceding()
		if row == nil {
			return
		}
		m.top = row
	}
}

// view draws the screen, a line per row and the status line.
func (m *explorer) view() string {
	rows := make([]string, 0, m.height+1)
	if m.raw != nil {
		rows = m.raw.appendLines(rows, m.height)
	} else {
		for row := m.top; row != nil && len(rows) < m.height; row = row.following() {
			rows = append(rows, m.drawRow(row))
		}
	}
	for len(rows) < m.height {
		rows = append(rows, "")
	}
	return strings.Join(append(rows, m.drawStatus()), "\n")
}

// drawRow draws one value: its key or place, and its text, or the start of its JSON while it is folded.
func (m *explorer) drawRow(row *node) string {
	mark := "  "
	switch {
	case row.isOpen:
		mark = "▾ "
	case row.isContainer:
		mark = "▸ "
	}
	name := ""
	switch {
	case row.key != "":
		name = row.key[1:len(row.key)-1] + ": "
	case row.parent != nil:
		name = strconv.Itoa(row.index) + ": "
	}
	// A deep value keeps half of the screen for its text.
	start := strings.Repeat("  ", min(row.depth(), m.width/4)) + mark
	room := max(1, m.width-2-runewidth.StringWidth(start))
	name = fitLine(name, room)
	text := ""
	if room -= runewidth.StringWidth(name); room > 0 && !row.isOpen {
		text = preview(row.raw, room)
	}
	if row == m.cursor {
		return colorize(m.isColored, cursorColor, "> "+start+name+text)
	}
	return "  " + start + colorize(m.isColored, keyColor, name) + text
}

// preview returns the start of a value's JSON, in one line.
func preview(raw string, width int) string {
	// Enough to fill the line, whatever the characters, without reading a large value.
	end := min(len(raw), 8*width)
	for end < len(raw) && !utf8.RuneStart(raw[end]) {
		end--
	}
	start := raw[:end]
	if raw[0] == '{' || raw[0] == '[' {
		start = strings.Join(strings.Fields(start), " ")
	}
	if end < len(raw) {
		start += "…"
	}
	return fitLine(start, width)
}

// drawStatus draws the line under the rows: what is typed, found or selected, and the keys.
func (m *explorer) drawStatus() string {
	if m.isSearching {
		return fitLine("/"+m.search+"_", m.width)
	}
	help := treeHelp
	if m.raw != nil {
		help = rawHelp
	}
	state := m.message
	switch {
	case state != "":
	case m.failure != nil:
		state = "the list ended early: " + m.failure.Error()
	case m.cursor == nil && m.isFetching:
		state = "fetching"
	case m.cursor == nil:
		state = "no items"
	default:
		state = m.cursor.path()
	}
	if state != "" {
		help = state + " · " + help
	}
	return colorize(m.isColored, statusColor, fitLine(strings.ReplaceAll(help, "\n", " "), m.width))
}
