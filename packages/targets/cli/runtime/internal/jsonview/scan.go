package jsonview

import "strings"

// These functions find the values in a JSON text by their brackets and quotes. None of them goes back or calls
// itself, so a text of any depth is read once. They take any text: what is not JSON gives values that are not
// either.

// skipSpacing returns where the next key, value or bracket starts.
func skipSpacing(text string, at int) int {
	for at < len(text) {
		switch text[at] {
		case ' ', '\t', '\r', '\n', ',', ':':
			at++
		default:
			return at
		}
	}
	return at
}

// skipString returns where a string ends that starts at a quote.
func skipString(text string, at int) int {
	for at++; at < len(text); at++ {
		switch text[at] {
		case '\\':
			at++
		case '"':
			return at + 1
		}
	}
	return len(text)
}

// skipValue returns where a value ends, or its start when there is none.
func skipValue(text string, at int) int {
	depth := 0
	for at < len(text) {
		switch text[at] {
		case '"':
			at = skipString(text, at)
		case '{', '[':
			depth++
			at++
		case '}', ']':
			if depth == 0 {
				return at
			}
			depth--
			at++
		default:
			at = skipWord(text, skipSpacing(text, at))
		}
		if depth == 0 {
			return at
		}
	}
	return at
}

// skipWord returns where a number, true, false or null ends.
func skipWord(text string, at int) int {
	for at < len(text) && strings.IndexByte(" \t\r\n,:{}[]\"", text[at]) < 0 {
		at++
	}
	return at
}

// readStart reads up to the next value of a container, from after its bracket or the value before. It returns the
// value's key as it is written, or nothing in an array, and where the value starts. When there are no more, it
// returns where the container's closing bracket is.
func readStart(text string, at int, isObject bool) (key string, start int, hasMore bool) {
	at = skipSpacing(text, at)
	if at >= len(text) || text[at] == '}' || text[at] == ']' {
		return "", at, false
	}
	if isObject && text[at] == '"' {
		end := skipString(text, at)
		return text[at:end], skipSpacing(text, end), true
	}
	return "", at, true
}

// isContainerAt tells whether an object or an array with something in it starts at a place.
func isContainerAt(text string, at int) bool {
	return at < len(text) && (text[at] == '{' || text[at] == '[') && !isEmptyContainer(text[at:])
}

// isDeeper tells whether a text has values inside more than a number of others.
func isDeeper(text string, limit int) bool {
	depth := 0
	for at := 0; at < len(text); {
		switch text[at] {
		case '"':
			at = skipString(text, at)
			continue
		case '{', '[':
			if depth++; depth > limit {
				return true
			}
		case '}', ']':
			depth--
		}
		at++
	}
	return false
}
