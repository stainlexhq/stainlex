// Command startup-probe is a small CLI that links every module a generated one does. Its tests start it on
// a terminal: one that never answers (ruling R55), and one that must be left as it was.
package main

import (
	"context"
	"os"
	"strings"

	"stainlex.invalid/cli/internal/autocomplete"
	"stainlex.invalid/cli/pkg/cmd"

	"github.com/tidwall/gjson"
	docs "github.com/urfave/cli-docs/v3"
	"github.com/urfave/cli/v3"
)

// listThenPanic is a list whose second page has a bug in its reading.
func listThenPanic(yield func(gjson.Result, error) bool) {
	if yield(gjson.Parse(`{"id":1}`), nil) {
		panic("a broken page")
	}
}

func main() {
	// What a package's init wrote to the terminal comes before this.
	os.Stdout.WriteString("main\n")
	show := func(output *os.File) cli.ActionFunc {
		return func(_ context.Context, command *cli.Command) error {
			return cmd.ShowJSON(gjson.Parse(`{"id":1}`), cmd.DisplayOptions{
				Format: command.Args().First(), IsFormatExplicit: true, Output: output,
			})
		}
	}
	app := &cli.Command{Name: "startup-probe", Commands: []*cli.Command{
		{Name: "__complete", Action: autocomplete.Complete},
		{Name: "@manpages", Action: func(_ context.Context, command *cli.Command) error {
			_, err := docs.ToManWithSection(command.Root(), 1)
			return err
		}},
		{Name: "show", Action: show(os.Stdout)},
		{Name: "show-error", Action: show(os.Stderr)},
		{Name: "list", Action: func(_ context.Context, command *cli.Command) error {
			options := cmd.DisplayOptions{Format: "explore", IsFormatExplicit: true, Output: os.Stdout}
			return cmd.ShowJSONIterator(listThenPanic, 0, options)
		}},
	}}
	// The input of a completion script's call has flags among its words.
	app.Commands[0].SkipFlagParsing = true
	if err := app.Run(context.Background(), os.Args); err != nil {
		os.Stderr.WriteString(strings.TrimSpace(err.Error()) + "\n")
		os.Exit(1)
	}
}
