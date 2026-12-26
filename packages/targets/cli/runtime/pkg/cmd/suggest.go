package cmd

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/urfave/cli/v3"
)

// minSimilarity is how alike a name must be to what was typed to be suggested, from 0 to 1.
const minSimilarity = 0.7

func init() {
	cli.SuggestCommand = suggestCommand
	cli.ShowCommandHelp = showCommandHelp
}

// showCommandHelp shows the help of the command that name names under parent. The library also calls it for a
// word that names no command: a command with none under it then took the word as its argument, and shows its
// own help.
func showCommandHelp(ctx context.Context, parent *cli.Command, name string) error {
	if len(parent.Commands) == 0 {
		return cli.ShowSubcommandHelp(parent)
	}
	if slices.ContainsFunc(parent.Commands, func(command *cli.Command) bool { return command.HasName(name) }) {
		return cli.DefaultShowCommandHelp(ctx, parent, name)
	}
	message := fmt.Sprintf("unknown command %q.", name)
	if suggestion := suggestCommand(parent.Commands, name); suggestion != "" {
		message += " " + suggestion
	}
	return cli.Exit(fmt.Sprintf("%s To list the commands: %s --help", message, parent.FullName()), 3)
}

// suggestCommand asks whether the user meant the command most like what they typed, or returns an empty text
// when none is like it.
func suggestCommand(commands []*cli.Command, typed string) string {
	nearest, similarity := "", minSimilarity
	for _, command := range commands {
		if command.Hidden {
			continue
		}
		for _, name := range command.Names() {
			if found := measureSimilarity(strings.ToLower(typed), strings.ToLower(name)); found > similarity {
				nearest, similarity = name, found
			}
		}
	}
	if nearest == "" {
		return ""
	}
	return fmt.Sprintf("Did you mean %q?", nearest)
}

// measureSimilarity returns the Jaro similarity of two texts, from 0 to 1. It counts the characters they
// share at nearly the same place, and how many of those are in another order.
func measureSimilarity(left string, right string) float64 {
	from, to := []rune(left), []rune(right)
	reach := max(0, max(len(from), len(to))/2-1)
	isTaken := make([]bool, len(to))
	var shared []rune
	for index, char := range from {
		for other := max(0, index-reach); other <= min(len(to)-1, index+reach); other++ {
			if !isTaken[other] && to[other] == char {
				isTaken[other] = true
				shared = append(shared, char)
				break
			}
		}
	}
	if len(shared) == 0 {
		return 0
	}
	misplaced := 0
	next := 0
	for index, char := range to {
		if isTaken[index] {
			if shared[next] != char {
				misplaced++
			}
			next++
		}
	}
	count := float64(len(shared))
	return (count/float64(len(from)) + count/float64(len(to)) + (count-float64(misplaced)/2)/count) / 3
}
