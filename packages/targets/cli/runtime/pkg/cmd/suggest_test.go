package cmd

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/urfave/cli/v3"
)

func TestSuggestCommand(t *testing.T) {
	action := func(context.Context, *cli.Command) error { return nil }
	tests := map[string]struct {
		args []string
		want string
	}{
		"a command":             {[]string{"stroe:order"}, `No help topic for 'stroe:order'. Did you mean "store:orders"?`},
		"a command of a group":  {[]string{"store:orders", "creat"}, `No help topic for 'creat'. Did you mean "create"?`},
		"a space for the colon": {[]string{"store", "orders"}, `No help topic for 'store'. Did you mean "store:orders"?`},
		"another case":          {[]string{"PETS"}, `No help topic for 'PETS'. Did you mean "pets"?`},
		"nothing like it":       {[]string{"zzzz"}, `No help topic for 'zzzz'`},
		"a hidden command":      {[]string{"manpages"}, `No help topic for 'manpages'`},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			root := &cli.Command{
				Name: "acme", Suggest: true, HideHelpCommand: true,
				ExitErrHandler: func(context.Context, *cli.Command, error) {},
				Commands: []*cli.Command{
					{Name: "@manpages", Hidden: true, Action: action},
					{Name: "pets", Action: action},
					{Name: "store:orders", Suggest: true, Commands: []*cli.Command{
						{Name: "retrieve", Action: action}, {Name: "create", Action: action},
					}},
				},
			}
			assert.EqualError(t, root.Run(t.Context(), append([]string{"acme"}, test.args...)), test.want)
		})
	}
}

func TestMeasureSimilarity(t *testing.T) {
	assert.InDelta(t, 0.944, measureSimilarity("martha", "marhta"), 0.001)
	assert.InDelta(t, 0.767, measureSimilarity("dixon", "dicksonx"), 0.001)
	assert.InDelta(t, 1.0, measureSimilarity("a", "a"), 0.001)
	assert.Zero(t, measureSimilarity("abc", "xyz"))
	assert.Zero(t, measureSimilarity("", "a"))
}
