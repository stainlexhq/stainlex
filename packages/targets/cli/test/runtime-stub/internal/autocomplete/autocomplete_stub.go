// Package autocomplete stands in for the runtime package of M10 task 801 in the compile test of 806.
package autocomplete

import (
	"context"

	"github.com/urfave/cli/v3"
)

// Complete does nothing.
func Complete(context.Context, *cli.Command) error { return nil }

// PrintScript does nothing.
func PrintScript(context.Context, *cli.Command) error { return nil }
