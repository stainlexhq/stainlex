package jsonview

import (
	"errors"
	"fmt"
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

// maxResults is how many results of the work beside the explorer may wait for it.
const maxResults = 64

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

// terminal is what an explorer runs on.
type terminal struct {
	input    io.Reader
	output   io.Writer
	signals  <-chan os.Signal
	readSize func() (int, int, error)
	resume   func() error // takes the terminal back after the program was stopped
}

// runOnTerminal runs an explorer and leaves the terminal as it was. It asks the terminal nothing, because one
// that does not answer would keep the user waiting.
func runOnTerminal(model *explorer, input *os.File, output *os.File) error {
	signals := make(chan os.Signal, 4)
	signal.Notify(signals, os.Interrupt, syscall.SIGTERM, syscall.SIGHUP, resumeSignal)
	defer signal.Stop(signals)
	outputBefore, err := term.GetState(output.Fd())
	if err != nil {
		return err
	}
	defer func() { _ = term.Restore(output.Fd(), outputBefore) }()
	inputBefore, err := term.MakeRaw(input.Fd())
	if err != nil {
		return err
	}
	defer func() { _ = term.Restore(input.Fd(), inputBefore) }()
	if err := enableSequences(input, output); err != nil {
		return err
	}
	defer func() { _, _ = io.WriteString(output, closeScreen) }()
	if _, err := io.WriteString(output, openScreen); err != nil {
		return err
	}
	return model.run(terminal{
		input: input, output: output, signals: signals,
		readSize: func() (int, int, error) { return term.GetSize(output.Fd()) },
		resume: func() error {
			// The shell had the terminal meanwhile.
			if _, err := term.MakeRaw(input.Fd()); err != nil {
				return err
			}
			_, err := io.WriteString(output, openScreen)
			return err
		},
	})
}

// run draws the explorer and handles keys, items and new sizes, until the user quits. It returns an error when
// something else ends it.
func (m *explorer) run(screen terminal) error {
	keys := readKeys(screen.input)
	results := make(chan func(), maxResults)
	deliver := func(result func()) { results <- result }
	ticker := time.NewTicker(resizeTime)
	defer ticker.Stop()
	shown, width, height := "", 0, 0
	for !m.isDone {
		if newWidth, newHeight, err := screen.readSize(); err == nil && newWidth > 0 && (newWidth != width || newHeight != height) {
			width, height, shown = newWidth, newHeight, ""
			m.resize(width, height)
		}
		for next := m.nextWork(); next != nil; next = m.nextWork() {
			go func() {
				defer deliverPanic(deliver)
				next(deliver)
			}()
		}
		if view := m.view(); view != shown {
			shown = view
			if _, err := io.WriteString(screen.output, toFrame(view)); err != nil {
				return err
			}
		}
		pressed := keys
		if m.searching != nil && time.Since(m.searching.start) < searchHold {
			pressed = nil
		}
		select {
		case key, isOpen := <-pressed:
			if !isOpen {
				return errors.New("the explorer's input ended")
			}
			m.press(key)
		case result := <-results:
			result()
			// Items that came together are drawn together.
			for range len(results) {
				(<-results)()
			}
		case received := <-screen.signals:
			switch received {
			case os.Interrupt:
				m.isDone = true
			case resumeSignal:
				if err := screen.resume(); err != nil {
					return err
				}
				shown = ""
			default:
				return fmt.Errorf("the explorer was ended by a signal: %v", received)
			}
		case <-ticker.C:
		}
	}
	return nil
}

// deliverPanic delivers a panic of the work beside the explorer, if there is one. In a goroutine it would end the
// program with the terminal as the explorer has it; in the explorer it reaches the calls that restore it.
func deliverPanic(deliver func(func())) {
	if value := recover(); value != nil {
		deliver(func() { panic(value) })
	}
}

// toFrame returns what draws a view over the one before it.
func toFrame(view string) string {
	const eraseLine = "\x1b[2K"
	return "\x1b[H" + eraseLine + strings.ReplaceAll(view, "\n", "\r\n"+eraseLine)
}
