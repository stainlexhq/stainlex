package requestflag

import (
	"strconv"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/urfave/cli/v3"
)

// listNumbers returns the numbers from 1 to count, as texts.
func listNumbers(count int) []string {
	numbers := make([]string, count)
	for index := range numbers {
		numbers[index] = strconv.Itoa(index + 1)
	}
	return numbers
}

func TestUsageInHelp(t *testing.T) {
	status := []string{"available", "sold"}
	owner := &Flag[map[string]any]{Name: "owner", Usage: "Its owner", BodyPath: "owner"}
	kind := &InnerFlag[string]{Name: "owner.kind", Usage: "What it is", InnerField: "kind", Required: true, AllowedValues: []string{"person"}}
	kind.SetOuterFlag(owner)
	note := &InnerFlag[string]{Name: "owner.note", Usage: "A note", InnerField: "note"}
	note.SetOuterFlag(owner)
	tests := map[string]struct {
		flag cli.Flag
		want string
	}{
		"required":              {&Flag[string]{Name: "name", Usage: "Its name", BodyPath: "name", Required: true}, "--name string\t(required) Its name"},
		"optional":              {&Flag[string]{Name: "name", Usage: "Its name", BodyPath: "name"}, "--name string\tIts name"},
		"a constant":            {&Flag[string]{Name: "kind", Usage: "Its kind", BodyPath: "kind", Required: true, Const: true, Default: "pet"}, "--kind string\tIts kind (default: pet)"},
		"allowed values":        {&Flag[string]{Name: "status", Usage: "Its status", QueryPath: "status", AllowedValues: status}, "--status string\tIts status (one of: available, sold)"},
		"both, of a list":       {&Flag[[]string]{Name: "status", Usage: "Any status", QueryPath: "status", Required: true, AllowedValues: status}, "--status string [ --status string ]\t(required) Any status (each one of: available, sold)"},
		"values that need care": {&Flag[string]{Name: "size", QueryPath: "size", AllowedValues: []string{"", "a, b", "`c`", "\x1b[31m", "\u202e", "é"}}, `--size string` + "\t" + `(one of: "", "a, b", "'c'", "\x1b[31m", "\u202e", é)`},
		"many allowed values":   {&Flag[int64]{Name: "size", QueryPath: "size", AllowedValues: listNumbers(12)}, "--size int\t(one of: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 and 2 more)"},
		"as many as are shown":  {&Flag[int64]{Name: "size", QueryPath: "size", AllowedValues: listNumbers(10)}, "--size int\t(one of: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10)"},
		"an object":             {owner, "--owner object	Its owner"},
		"required in an object": {kind, "--owner.kind string\t(required in --owner) What it is (one of: person)"},
		"optional in an object": {note, "--owner.note string\tA note"},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			assert.Equal(t, test.want, cli.FlagStringer(test.flag))
		})
	}
}
