// Command startup-probe is a small CLI that links every module a generated one does. Its test starts it on a
// terminal that never answers (ruling R55).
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

func main() {
	// What a package's init wrote to the terminal comes before this.
	os.Stdout.WriteString("main\n")
	app := &cli.Command{Name: "startup-probe", Commands: []*cli.Command{
		{Name: "__complete", Action: autocomplete.Complete},
		{Name: "@manpages", Action: func(_ context.Context, command *cli.Command) error {
			_, err := docs.ToManWithSection(command.Root(), 1)
			return err
		}},
		{Name: "show", Action: func(_ context.Context, command *cli.Command) error {
			return cmd.ShowJSON(gjson.Parse(`{"id":1}`), cmd.DisplayOptions{
				Format: command.Args().First(), IsFormatExplicit: true, Output: os.Stdout,
			})
		}},
	}}
	// The input of a completion script's call has flags among its words.
	app.Commands[0].SkipFlagParsing = true
	if err := app.Run(context.Background(), os.Args); err != nil {
		os.Stderr.WriteString(strings.TrimSpace(err.Error()) + "\n")
		os.Exit(1)
	}
}
