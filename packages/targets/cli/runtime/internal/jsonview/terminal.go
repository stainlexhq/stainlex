package jsonview

import (
	"io"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/charmbracelet/x/term"
)

// resizeTime is how often the size of the terminal is looked at. Not every system tells when it changes.
const resizeTime = 250 * time.Millisecond

const (
	// openScreen shows a screen of its own, without a cursor, that cuts long lines.
	openScreen = "\x1b[?1049h\x1b[?25l\x1b[?7l"
	// closeScreen returns to what the terminal showed before.
	closeScreen = "\x1b[?7h\x1b[?25h\x1b[?1049l"
)

// explore runs an explorer on the terminal, then prints the value the user picked, if any. It returns the error
// that ended a list.
func explore(model *explorer) error {
	if err := runOnTerminal(model, os.Stdin, os.Stdout); err != nil {
		return err
	}
	return model.finish(os.Stdout)
}

// runOnTerminal runs an explorer and leaves the terminal as it was. It asks the terminal nothing, because one
// that does not answer would keep the user waiting.
func runOnTerminal(model *explorer, input *os.File, output *os.File) error {
	before, err := term.MakeRaw(input.Fd())
	if err != nil {
		return err
	}
	defer func() { _ = term.Restore(input.Fd(), before) }()
	if err := enableSequences(input, output); err != nil {
		return err
	}
	if _, err := io.WriteString(output, openScreen); err != nil {
		return err
	}
	defer func() { _, _ = io.WriteString(output, closeScreen) }()

	interrupts := make(chan os.Signal, 1)
	signal.Notify(interrupts, os.Interrupt, syscall.SIGTERM)
	defer signal.Stop(interrupts)
	return model.run(input, output, interrupts, func() (int, int, error) { return term.GetSize(output.Fd()) })
}

// run draws the explorer and handles keys, items and new sizes, until the user quits.
func (m *explorer) run(input io.Reader, output io.Writer, interrupts <-chan os.Signal, readSize func() (int, int, error)) error {
	keys := readKeys(input)
	// It has room for the one fetch that may still run when the user quits.
	fetches := make(chan fetched, 1)
	ticker := time.NewTicker(resizeTime)
	defer ticker.Stop()
	shown, width, height := "", 0, 0
	for !m.isDone {
		if newWidth, newHeight, err := readSize(); err == nil && newWidth > 0 && (newWidth != width || newHeight != height) {
			width, height, shown = newWidth, newHeight, ""
			m.resize(width, height)
		}
		if fetch := m.nextFetch(); fetch != nil {
			go func() { fetches <- catchPanic(fetch) }()
		}
		if view := m.view(); view != shown {
			shown = view
			if _, err := io.WriteString(output, toFrame(view)); err != nil {
				return err
			}
		}
		select {
		case key, isOpen := <-keys:
			if isOpen {
				m.press(key)
			} else {
				m.isDone = true
			}
		case result := <-fetches:
			if result.panic != nil {
				// Here it reaches the calls that restore the terminal.
				panic(result.panic)
			}
			m.addItems(result)
		case <-interrupts:
			m.isDone = true
		case <-ticker.C:
		}
	}
	return nil
}

// catchPanic runs a fetch. A panic in a goroutine would end the program with the terminal as the explorer has
// it, so it becomes part of the result.
func catchPanic(fetch func() fetched) (result fetched) {
	defer func() {
		if value := recover(); value != nil {
			result = fetched{panic: value}
		}
	}()
	return fetch()
}

// toFrame returns what draws a view over the one before it.
func toFrame(view string) string {
	const eraseLine = "\x1b[2K"
	return "\x1b[H" + eraseLine + strings.ReplaceAll(view, "\n", "\r\n"+eraseLine)
}
