package cmd

import (
	"bytes"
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
		"a command":             {[]string{"stroe:order"}, `unknown command "stroe:order". Did you mean "store:orders"? To list the commands: acme --help`},
		"a command of a group":  {[]string{"store:orders", "creat"}, `unknown command "creat". Did you mean "create"? To list the commands: acme store:orders --help`},
		"a space for the colon": {[]string{"store", "orders"}, `unknown command "store". Did you mean "store:orders"? To list the commands: acme --help`},
		"another case":          {[]string{"PETS"}, `unknown command "PETS". Did you mean "pets"? To list the commands: acme --help`},
		"nothing like it":       {[]string{"zzzz"}, `unknown command "zzzz". To list the commands: acme --help`},
		"a hidden command":      {[]string{"manpages"}, `unknown command "manpages". To list the commands: acme --help`},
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

func TestHelpAfterAnArgument(t *testing.T) {
	var output bytes.Buffer
	root := &cli.Command{
		Name: "acme", HideHelpCommand: true, Writer: &output,
		Commands: []*cli.Command{{Name: "pets", Commands: []*cli.Command{
			{Name: "retrieve", Usage: "Get a pet", HideHelpCommand: true, Action: func(context.Context, *cli.Command) error { return nil }},
			{Name: "create", Usage: "Add a pet"},
		}}},
	}
	assert.NoError(t, root.Run(t.Context(), []string{"acme", "pets", "retrieve", "p1", "--help"}))
	assert.Contains(t, output.String(), "acme pets retrieve - Get a pet")
}

func TestMeasureSimilarity(t *testing.T) {
	assert.InDelta(t, 0.944, measureSimilarity("martha", "marhta"), 0.001)
	assert.InDelta(t, 0.767, measureSimilarity("dixon", "dicksonx"), 0.001)
	assert.InDelta(t, 1.0, measureSimilarity("a", "a"), 0.001)
	assert.Zero(t, measureSimilarity("abc", "xyz"))
	assert.Zero(t, measureSimilarity("", "a"))
}
