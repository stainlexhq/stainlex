// Package jsonview shows JSON on a terminal: as a tree to fold, search and print from, or laid out for reading.
package jsonview

import (
	"fmt"
	"io"
	"iter"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/lipgloss"
	"github.com/tidwall/gjson"
	"github.com/tidwall/pretty"
)

// fetchTime is how long items are fetched for before those that arrived are shown.
const fetchTime = 200 * time.Millisecond

// The text under the tree.
const (
	treeHelp = "arrows move and fold · / search · n next · p print · r raw · q quit"
	rawHelp  = "arrows scroll · r back · p print · q quit"
)

// The looks of the tree. A terminal without colours shows the same text.
var (
	cursorStyle = lipgloss.NewStyle().Reverse(true)
	keyStyle    = lipgloss.NewStyle().Foreground(lipgloss.Color("6"))
	statusStyle = lipgloss.NewStyle().Faint(true)
)

// ExploreValue lets the user browse one value on the terminal, until they quit.
func ExploreValue(value gjson.Result) error {
	root := newNode(nil, 0, entry{raw: value.Raw})
	root.isOpen = true
	return explore(root)
}

// ExploreItems lets the user browse the items of a list on the terminal, until they quit. Items are fetched
// when the user gets to them.
func ExploreItems(items iter.Seq2[gjson.Result, error]) error {
	return explore(newList(items))
}

// explore runs the explorer, then prints the value the user picked, if any. It returns the error that ended a
// list.
func explore(root *node) error {
	final, err := tea.NewProgram(newExplorer(root), tea.WithAltScreen(), tea.WithOutput(os.Stdout)).Run()
	if err != nil {
		return err
	}
	return final.(explorer).finish(os.Stdout)
}

// explorer is the state of the explorer.
type explorer struct {
	root   *node
	top    *node // the first row on the screen
	cursor *node // the selected row, or nil in an empty list
	width  int
	height int // of the rows, without the status line

	isSearching bool     // whether the user is typing what to search for
	search      string   // what to search for, as typed so far
	message     string   // what the last key found, until the next key
	raw         *rawView // the selected value as text, while that is shown

	isFetching bool
	failure    error // what ended the list
	picked     *node // the value to print after the explorer closes
}

// itemsMsg holds items that were fetched.
type itemsMsg struct {
	items []entry
	isEnd bool
	err   error // what ended the list
}

// newExplorer returns the explorer of a tree.
func newExplorer(root *node) explorer {
	model := explorer{root: root, width: 80, height: 23, isFetching: root.isRemote}
	if !root.isRemote {
		model.top, model.cursor = root, root
	}
	return model
}

// finish prints the value the user picked, and ends every reading that is not over.
func (m explorer) finish(output io.Writer) error {
	// A fetch that still runs cannot be ended from here: it ends with the program.
	if !m.isFetching {
		m.root.close()
	}
	if m.picked != nil {
		text := EscapeControls(string(pretty.Pretty([]byte(m.picked.raw))))
		if _, err := io.WriteString(output, text); err != nil {
			return err
		}
	}
	return m.failure
}

// Init fetches the first items of a list.
func (m explorer) Init() tea.Cmd {
	if !m.isFetching {
		return nil
	}
	return m.fetch()
}

// Update handles a key, a new size or items that arrived.
func (m explorer) Update(message tea.Msg) (tea.Model, tea.Cmd) {
	var command tea.Cmd
	switch message := message.(type) {
	case tea.WindowSizeMsg:
		m.resize(message.Width, message.Height)
	case itemsMsg:
		m.addItems(message)
	case tea.KeyMsg:
		m.message = ""
		switch {
		case m.isSearching:
			command = m.handleSearchKey(message)
		case m.raw != nil:
			command = m.handleRawKey(message.String())
		default:
			command = m.handleKey(message.String())
		}
	}
	if m.needsItems() {
		m.isFetching = true
		command = tea.Batch(command, m.fetch())
	}
	return m, command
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
func (m explorer) needsItems() bool {
	if !m.root.isRemote || m.root.isRead || m.isFetching {
		return false
	}
	row := m.top
	for count := 0; count < m.height && row != nil; count++ {
		row = row.following()
	}
	return row == nil
}

// fetch fetches a screen of items, or fewer when they are slow. Until its message arrives, nothing else may
// read the list.
func (m explorer) fetch() tea.Cmd {
	list, count := m.root, m.height
	return func() tea.Msg {
		fetched := itemsMsg{}
		for start := time.Now(); len(fetched.items) < count; {
			item, hasMore := list.next()
			if !hasMore || item.err != nil {
				fetched.isEnd, fetched.err = true, item.err
				break
			}
			fetched.items = append(fetched.items, item)
			if time.Since(start) > fetchTime {
				break
			}
		}
		return fetched
	}
}

// addItems adds items to the list.
func (m *explorer) addItems(fetched itemsMsg) {
	m.isFetching = false
	m.root.isRead, m.failure = fetched.isEnd, fetched.err
	for _, item := range fetched.items {
		m.root.children = append(m.root.children, newNode(m.root, len(m.root.children), item))
	}
	if m.cursor == nil && len(m.root.children) > 0 {
		m.top, m.cursor = m.root.children[0], m.root.children[0]
	}
}

// handleKey handles a key in the tree.
func (m *explorer) handleKey(key string) tea.Cmd {
	switch key {
	case "q", "esc", "ctrl+c":
		return tea.Quit
	case "/":
		m.isSearching, m.search = true, ""
		return nil
	}
	if m.cursor == nil {
		return nil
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
		m.cursor.isOpen = !m.cursor.isOpen && m.cursor.isContainer()
	case "right", "l":
		if m.cursor.isOpen {
			m.move((*node).following, 1, m.height-1)
		} else {
			m.cursor.isOpen = m.cursor.isContainer()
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
		m.picked = m.cursor
		return tea.Quit
	}
	return nil
}

// handleSearchKey handles a key while the user types what to search for.
func (m *explorer) handleSearchKey(message tea.KeyMsg) tea.Cmd {
	switch message.Type {
	case tea.KeyCtrlC:
		return tea.Quit
	case tea.KeyEsc:
		m.isSearching = false
	case tea.KeyEnter:
		m.isSearching = false
		m.find()
	case tea.KeyBackspace:
		_, size := utf8.DecodeLastRuneInString(m.search)
		m.search = m.search[:len(m.search)-size]
	case tea.KeyRunes, tea.KeySpace:
		m.search += string(message.Runes)
	}
	return nil
}

// handleRawKey handles a key while a value is shown as text.
func (m *explorer) handleRawKey(key string) tea.Cmd {
	switch key {
	case "q", "ctrl+c":
		return tea.Quit
	case "r", "esc":
		m.raw = nil
	case "p":
		m.picked = m.cursor
		return tea.Quit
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
	return nil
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

// find goes to the next match of the search, from the start again after the last one.
func (m *explorer) find() {
	wanted := m.search
	if wanted == "" || m.cursor == nil {
		return
	}
	found := m.cursor.search(wanted)
	if found == nil {
		found = m.root.search(wanted)
		m.message = "search went on from the start"
	}
	if found == nil {
		m.message = fmt.Sprintf("%q is not here", wanted)
		if m.root.isRemote && !m.root.isRead {
			m.message = fmt.Sprintf("%q is not in the %d items fetched so far", wanted, len(m.root.children))
		}
		return
	}
	for parent := found.parent; parent != nil; parent = parent.parent {
		parent.isOpen = true
	}
	m.cursor = found
	m.follow(m.height / 2)
}

// View draws the screen.
func (m explorer) View() string {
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
func (m explorer) drawRow(row *node) string {
	mark := "  "
	switch {
	case row.isOpen:
		mark = "▾ "
	case row.isContainer():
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
	room := max(1, m.width-2-lipgloss.Width(start))
	name = fitLine(name, room)
	text := ""
	if room -= lipgloss.Width(name); room > 0 && !row.isOpen {
		text = preview(row.raw, room)
	}
	if row == m.cursor {
		return cursorStyle.Render("> " + start + name + text)
	}
	return "  " + start + keyStyle.Render(name) + text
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
func (m explorer) drawStatus() string {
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
	return statusStyle.Render(fitLine(strings.ReplaceAll(help, "\n", " "), m.width))
}
