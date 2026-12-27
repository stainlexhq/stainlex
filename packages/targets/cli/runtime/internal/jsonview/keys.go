package jsonview

import (
	"io"
	"strings"
	"time"
	"unicode/utf8"
)

// escapeTime is how long the rest of a key's sequence may take. Without it, the user pressed Esc itself.
const escapeTime = 50 * time.Millisecond

// controlKeys names the keys a terminal sends as one control character. Others are ignored.
var controlKeys = map[rune]string{
	'\x02': "ctrl+b", '\x03': "ctrl+c", '\x06': "ctrl+f", '\b': "backspace", '\x7f': "backspace", '\r': "enter", '\n': "enter",
}

// sequenceKeys names the keys a terminal sends as an escape sequence, by what follows the escape character.
// Terminals differ in what they send.
var sequenceKeys = map[string]string{
	"[A": "up", "[B": "down", "[C": "right", "[D": "left", "OA": "up", "OB": "down", "OC": "right", "OD": "left",
	"[H": "home", "[F": "end", "OH": "home", "OF": "end", "[1~": "home", "[4~": "end", "[7~": "home", "[8~": "end",
	"[5~": "pgup", "[6~": "pgdown",
}

// readKeys reads the names of the keys pressed, until the input ends. It goes on reading after the explorer
// closes, because nothing can end a read from a terminal: it ends with the program.
func readKeys(input io.Reader) <-chan string {
	chunks := make(chan string)
	go func() {
		defer close(chunks)
		buffer := make([]byte, 1024)
		for {
			count, err := input.Read(buffer)
			if count > 0 {
				chunks <- string(buffer[:count])
			}
			if err != nil {
				return
			}
		}
	}()
	keys := make(chan string)
	go func() {
		defer close(keys)
		pending := ""
		for {
			var timeout <-chan time.Time
			if pending != "" {
				timeout = time.After(escapeTime)
			}
			var names []string
			select {
			case chunk, isOpen := <-chunks:
				if !isOpen {
					return
				}
				names, pending = decodeKeys(pending + chunk)
			case <-timeout:
				if pending == "\x1b" {
					names = []string{"esc"}
				}
				pending = ""
			}
			for _, name := range names {
				keys <- name
			}
		}
	}()
	return keys
}

// decodeKeys names the keys in what a terminal sent: a character is its own name. It leaves out the keys the
// explorer does not know, and returns the start of a key that is not whole yet.
func decodeKeys(sent string) (names []string, rest string) {
	for sent != "" {
		if sent[0] == '\x1b' {
			length := measureSequence(sent[1:])
			if length < 0 {
				return names, sent
			}
			if length == 0 {
				names = append(names, "esc")
			} else if name, isKnown := sequenceKeys[sent[1:1+length]]; isKnown {
				names = append(names, name)
			}
			sent = sent[1+length:]
			continue
		}
		if !utf8.FullRuneInString(sent) {
			return names, sent
		}
		char, size := utf8.DecodeRuneInString(sent)
		if name, isKnown := controlKeys[char]; isKnown {
			names = append(names, name)
		} else if char >= ' ' && char != utf8.RuneError {
			names = append(names, string(char))
		}
		sent = sent[size:]
	}
	return names, ""
}

// measureSequence returns the length of the escape sequence that follows an escape character: 0 when none
// does, or -1 when it is not whole.
func measureSequence(sent string) int {
	switch {
	case sent == "" || sent == "O":
		return -1
	case sent[0] == 'O':
		return 2
	case sent[0] != '[':
		return 0
	}
	// The sequence ends with a character from @ to ~.
	end := strings.IndexFunc(sent[1:], func(char rune) bool { return char >= '@' && char <= '~' })
	if end < 0 {
		return -1
	}
	return end + 2
}
