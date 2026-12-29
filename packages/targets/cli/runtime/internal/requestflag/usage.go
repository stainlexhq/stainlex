package requestflag

import (
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"github.com/urfave/cli/v3"
)

// maxShownValues is how many allowed values help lists. Completion offers all of them.
const maxShownValues = 10

// describeUsage returns a flag's help text with its requirement before it and its allowed values after it.
// The requirement comes first, so it is also seen where a long text is cut short, as in completion.
func describeUsage(requirement string, usage string, allowedValues []string, isList bool) string {
	parts := []string{requirement, usage}
	if len(allowedValues) > 0 {
		parts = append(parts, describeAllowedValues(allowedValues, isList))
	}
	return strings.TrimSpace(strings.Join(parts, " "))
}

// describeAllowedValues lists the first allowed values of a flag, and says how many more there are.
func describeAllowedValues(allowedValues []string, isList bool) string {
	shown := make([]string, min(len(allowedValues), maxShownValues))
	for index := range shown {
		shown[index] = showAllowedValue(allowedValues[index])
	}
	list := strings.Join(shown, ", ")
	if hidden := len(allowedValues) - len(shown); hidden > 0 {
		list += " and " + strconv.Itoa(hidden) + " more"
	}
	if isList {
		return "(each one of: " + list + ")"
	}
	return "(one of: " + list + ")"
}

// DescribeUndocumentedValues returns one sentence for each of a command's flags that has a value the API does not
// document, with the values it does. Such a value is sent too, because the API may have added it after the CLI was
// built. A list and a field of an object are looked at by element. The fields of a piped body are not values of flags,
// but for those an inner flag took.
func DescribeUndocumentedValues(cmd *cli.Command) []string {
	var sentences []string
	for _, flag := range cmd.Flags {
		limited, ok := flag.(interface {
			cli.DocGenerationMultiValueFlag
			GetAllowedValues() []string
		})
		if !ok || len(limited.GetAllowedValues()) == 0 {
			continue
		}
		var undocumented []string
		for _, value := range listGivenValues(flag) {
			if value == nil {
				continue
			}
			shown := strconv.Quote(fmt.Sprint(value))
			if !isDocumented(value, limited.GetAllowedValues()) && !slices.Contains(undocumented, shown) {
				undocumented = append(undocumented, shown)
			}
		}
		if len(undocumented) > 0 {
			sentences = append(sentences, fmt.Sprintf(
				"--%s got a value the API does not document: %s %s. It is sent as it is.", flag.Names()[0],
				strings.Join(undocumented, ", "), describeAllowedValues(limited.GetAllowedValues(), limited.IsMultiValueFlag())))
		}
	}
	return sentences
}

// listGivenValues returns the values a flag was given, each element of a list apart. Those of an inner flag are in the
// object, or the objects, of its outer flag.
func listGivenValues(flag cli.Flag) []any {
	inner, isInner := flag.(HasOuterFlag)
	if !isInner {
		if !IsGiven(flag) {
			return nil
		}
		return listElements(flag.Get())
	}
	outer := inner.GetOuterFlag()
	if !IsGiven(outer) {
		return nil
	}
	keys := append([]string{inner.GetInnerField()}, inner.GetDataAliases()...)
	var values []any
	for _, element := range listElements(outer.Get()) {
		object, _ := element.(map[string]any)
		value, _ := lookupFirst(object, keys, false)
		values = append(values, listElements(value)...)
	}
	return values
}

// listElements returns the elements of a list, or any other value as the only one. A null is none.
func listElements(value any) []any {
	held := reflect.ValueOf(value)
	if held.Kind() == reflect.Pointer {
		held = held.Elem()
	}
	if !held.IsValid() {
		return nil
	}
	if held.Kind() != reflect.Slice {
		return []any{held.Interface()}
	}
	elements := make([]any, held.Len())
	for index := range elements {
		elements[index] = held.Index(index).Interface()
	}
	return elements
}

// isDocumented tells whether a value is one of the allowed ones. A number may be written otherwise, as 1.0 for 1. A
// text that starts with `@`, or with `\@`, may stand for another one, so it counts as documented.
func isDocumented(value any, allowedValues []string) bool {
	text := fmt.Sprint(value)
	if strings.HasPrefix(strings.TrimPrefix(text, `\`), "@") || slices.Contains(allowedValues, text) {
		return true
	}
	number, _ := toNumber(value)
	return number != nil && slices.ContainsFunc(allowedValues, func(allowedValue string) bool {
		allowed, _ := toNumber(json.Number(allowedValue))
		if allowed == nil {
			return false
		}
		given, _ := number.Float64()
		documented, _ := allowed.Float64()
		return given == documented
	})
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
