package requestflag

import (
	"strconv"
	"strings"
	"unicode"
)

// maxShownValues is how many allowed values help lists. Completion offers all of them.
const maxShownValues = 10

// describeUsage returns a flag's help text with its requirement before it and its allowed values after it.
// The requirement comes first, so it is also seen where a long text is cut short, as in completion.
func describeUsage(requirement string, usage string, allowedValues []string, isList bool) string {
	parts := []string{requirement, usage}
	if len(allowedValues) > 0 {
		shown := make([]string, min(len(allowedValues), maxShownValues))
		for index := range shown {
			shown[index] = showAllowedValue(allowedValues[index])
		}
		list := strings.Join(shown, ", ")
		if hidden := len(allowedValues) - len(shown); hidden > 0 {
			list += " and " + strconv.Itoa(hidden) + " more"
		}
		label := "(one of: "
		if isList {
			label = "(each one of: "
		}
		parts = append(parts, label+list+")")
	}
	return strings.TrimSpace(strings.Join(parts, " "))
}

// showAllowedValue returns a value as a list in help shows it: in quotes when it would not read as one value
// there, or could control the terminal. The library reads words between backticks as the name of the flag's
// value, so none is left.
func showAllowedValue(value string) string {
	needsQuotes := func(char rune) bool {
		return !unicode.IsPrint(char) || strings.ContainsRune(" ,()\"`", char)
	}
	if value != "" && !strings.ContainsFunc(value, needsQuotes) {
		return value
	}
	return strings.ReplaceAll(strconv.Quote(value), "`", "'")
}
