// Package autocomplete completes a generated CLI's commands and flags in bash, zsh, fish and PowerShell. A
// shell's script, which PrintScript prints, asks the CLI itself through Complete, so it never holds a name or a
// text of the API.
package autocomplete

import (
	"context"
	"embed"
	"errors"
	"io"
	"slices"
	"strings"
	"unicode"

	"github.com/urfave/cli/v3"
)

// scripts holds the completion script of each shell.
//
//go:embed shellscripts
var scripts embed.FS

// scriptPaths are the scripts by the name of the shell.
var scriptPaths = map[string]string{
	"bash": "shellscripts/bash_autocomplete.bash",
	"fish": "shellscripts/fish_autocomplete.fish",
	"pwsh": "shellscripts/pwsh_autocomplete.ps1",
	"zsh":  "shellscripts/zsh_autocomplete.zsh",
}

// The first line of an answer says what completes the word.
const (
	wordsAnswer = "words" // the names on the lines that follow
	filesAnswer = "files" // the shell's own file names
)

// maxDescriptionLength is how many characters of a help text are shown beside a name.
const maxDescriptionLength = 80

// candidate is one name a word can become.
type candidate struct {
	name        string
	description string
}

// PrintScript prints the completion script of the shell the command's argument names.
func PrintScript(_ context.Context, cmd *cli.Command) error {
	path, isKnown := scriptPaths[cmd.Args().First()]
	if !isKnown || cmd.NArg() != 1 {
		return errors.New("name one shell: bash, zsh, fish or pwsh")
	}
	script, err := scripts.ReadFile(path)
	if err != nil {
		return err
	}
	_, err = cmd.Root().Writer.Write(script)
	return err
}

// Complete answers a completion script. The command's arguments are the words typed after the CLI's name, the
// last of them the one to complete, which may be empty. The answer is a line that says what completes it, and
// for wordsAnswer one line per name, with a tab and its description.
func Complete(_ context.Context, cmd *cli.Command) error {
	words := cmd.Args().Slice()
	if len(words) == 0 {
		words = []string{""}
	}
	last := len(words) - 1
	kind, candidates := findCandidates(cmd.Root(), words[:last], words[last])
	var answer strings.Builder
	answer.WriteString(kind + "\n")
	for _, found := range candidates {
		answer.WriteString(found.name + "\t" + found.description + "\n")
	}
	_, err := io.WriteString(cmd.Root().Writer, answer.String())
	return err
}

// findCandidates finds what completes a word that follows others.
func findCandidates(root *cli.Command, previous []string, word string) (string, []candidate) {
	lineage := []*cli.Command{root}
	for index := 0; index < len(previous); index++ {
		current := lineage[len(lineage)-1]
		typed := previous[index]
		if typed == "--" {
			return wordsAnswer, nil
		}
		if !strings.HasPrefix(typed, "-") {
			if child := findCommand(current, typed); child != nil {
				lineage = append(lineage, child)
			}
			continue
		}
		name, _, hasValue := strings.Cut(typed, "=")
		flag := findFlag(lineage, name)
		if hasValue || flag == nil || !takesValue(flag) {
			continue
		}
		index++
		if index == len(previous) {
			return completeValue(flag, "", word)
		}
	}
	if name, value, hasValue := strings.Cut(word, "="); hasValue && strings.HasPrefix(word, "-") {
		return completeValue(findFlag(lineage, name), name+"=", value)
	}
	current := lineage[len(lineage)-1]
	if children := current.VisibleCommands(); len(children) > 0 && !strings.HasPrefix(word, "-") {
		return wordsAnswer, listCommands(children, word)
	}
	return wordsAnswer, listFlags(lineage, word)
}

// findCommand returns the command under parent that a word names, or nil.
func findCommand(parent *cli.Command, name string) *cli.Command {
	for _, child := range parent.Commands {
		if slices.Contains(child.Names(), name) {
			return child
		}
	}
	return nil
}

// findFlag returns the flag a word such as `--name` stands for, or nil. A command's own flag hides one of the
// commands above it.
func findFlag(lineage []*cli.Command, word string) cli.Flag {
	name := strings.TrimLeft(word, "-")
	for index, command := range slices.Backward(lineage) {
		for _, flag := range command.Flags {
			if slices.Contains(flag.Names(), name) && (index == len(lineage)-1 || isInherited(flag)) {
				return flag
			}
		}
	}
	return nil
}

// isInherited tells whether the commands under a flag's own command take it too. Every command takes --help.
func isInherited(flag cli.Flag) bool {
	local, hasScope := flag.(cli.LocalFlag)
	return !hasScope || !local.IsLocal() || slices.Contains(flag.Names(), "help")
}

// takesValue tells whether the word after a flag is its value.
func takesValue(flag cli.Flag) bool {
	documented, isDocumented := flag.(cli.DocGenerationFlag)
	return !isDocumented || documented.TakesValue()
}

// completeValue finds what completes a flag's value: files, when it is a path or starts with the @ of one, else
// the flag's allowed values. prefix is the part of the word before the value: empty, or the flag and its `=`.
func completeValue(flag cli.Flag, prefix string, value string) (string, []candidate) {
	if strings.HasPrefix(value, "@") || isPath(flag) {
		return filesAnswer, nil
	}
	limited, isLimited := flag.(interface{ GetAllowedValues() []string })
	if !isLimited || !isCompletable(strings.TrimSuffix(prefix, "="), "") {
		return wordsAnswer, nil
	}
	var found []candidate
	for _, allowed := range limited.GetAllowedValues() {
		if allowed != "" && isCompletable(allowed, value) {
			found = append(found, candidate{name: prefix + allowed})
		}
	}
	return wordsAnswer, found
}

// isPath tells whether a flag's value is always a file's path.
func isPath(flag cli.Flag) bool {
	if text, isText := flag.(*cli.StringFlag); isText {
		return text.TakesFile
	}
	input, isInput := flag.(interface{ IsFileInput() bool })
	return isInput && input.IsFileInput()
}

// listCommands lists the commands whose name starts with a word.
func listCommands(commands []*cli.Command, word string) []candidate {
	var found []candidate
	for _, command := range commands {
		if isCompletable(command.Name, word) {
			found = append(found, candidate{command.Name, describe(command.Usage)})
		}
	}
	return found
}

// listFlags lists the flags of the last command of a lineage that start with a word, then those it inherits.
func listFlags(lineage []*cli.Command, word string) []candidate {
	var found []candidate
	isListed := map[string]bool{}
	for index, command := range slices.Backward(lineage) {
		for _, flag := range command.VisibleFlags() {
			if index < len(lineage)-1 && !isInherited(flag) {
				continue
			}
			for _, name := range flag.Names() {
				option := "--" + name
				if len(name) == 1 {
					option = "-" + name
				}
				if !isListed[name] && isCompletable(option, word) {
					found = append(found, candidate{option, describe(readUsage(flag))})
				}
				isListed[name] = true
			}
		}
	}
	return found
}

// readUsage returns a flag's help text.
func readUsage(flag cli.Flag) string {
	if documented, isDocumented := flag.(cli.DocGenerationFlag); isDocumented {
		return documented.GetUsage()
	}
	return ""
}

// isCompletable tells whether a word can become a name. A name with a character that means something to one of
// the shells is never offered: the shell would run what it says when the user presses Enter.
func isCompletable(name string, word string) bool {
	return strings.HasPrefix(name, word) && !strings.ContainsFunc(name, isSpecial)
}

// isSpecial tells whether a character of a name may mean something to a shell.
func isSpecial(char rune) bool {
	isLetter := char >= 'a' && char <= 'z' || char >= 'A' && char <= 'Z'
	isDigit := char >= '0' && char <= '9'
	return !isLetter && !isDigit && !strings.ContainsRune("-_.:", char)
}

// describe returns a help text as one short line that cannot control the terminal.
func describe(usage string) string {
	visible := strings.Map(func(char rune) rune {
		if !unicode.IsPrint(char) {
			return ' '
		}
		return char
	}, usage)
	text := []rune(strings.Join(strings.Fields(visible), " "))
	if len(text) > maxDescriptionLength {
		return string(text[:maxDescriptionLength-1]) + "…"
	}
	return string(text)
}
