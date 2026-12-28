package autocomplete

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/urfave/cli/v3"
)

// binaryName is the CLI the tests complete: this test program itself, under another name.
const binaryName = "acme-1.cli"

// TestMain lets the shells run this program as the CLI.
func TestMain(m *testing.M) {
	if strings.TrimSuffix(filepath.Base(os.Args[0]), ".exe") != binaryName {
		os.Exit(m.Run())
	}
	if err := newCommand().Run(context.Background(), os.Args); err != nil {
		os.Stderr.WriteString(err.Error())
		os.Exit(1)
	}
}

// attacks are texts that create the file `pwned` in a shell that runs what is in them.
var attacks = []string{
	"$(touch pwned)", "`touch pwned`", ";touch pwned;", "'; touch pwned; '", "\"; touch pwned; \"", "(touch pwned)",
	"$(New-Item pwned)", "'; New-Item pwned; '", "%(touch pwned)", "\ntouch pwned\n", "$(touch${IFS}pwned)", "|touch pwned",
}

// limitedFlag is a flag with allowed values, as requestflag.Flag is.
type limitedFlag struct {
	cli.StringFlag
	allowedValues []string
}

// GetAllowedValues returns the flag's allowed values.
func (f *limitedFlag) GetAllowedValues() []string { return f.allowedValues }

// newCommand returns a CLI as the generated one is while it answers a completion, with every attack as a
// command, a flag and a description.
func newCommand() *cli.Command {
	// It never runs a command it completes.
	refuse := func(context.Context, *cli.Command) error { panic("a command ran") }
	root := &cli.Command{
		Name: binaryName, Version: "1.0.0", HideHelpCommand: true, SkipFlagParsing: true,
		Flags: []cli.Flag{
			&cli.StringFlag{Name: "format", Usage: "How to print it"},
			&cli.BoolFlag{Name: "raw-output", Aliases: []string{"r"}, Usage: "No quotes"},
			&cli.StringFlag{Name: "root-only", Local: true},
			&cli.StringFlag{Name: "secret", Hidden: true},
		},
		Commands: []*cli.Command{
			{Name: "store:orders", Usage: "Orders", Commands: []*cli.Command{
				{Name: "create", Usage: "Create\n an\x1b[31m order", Action: refuse, Flags: []cli.Flag{
					&cli.StringFlag{Name: "name", Usage: strings.Join(attacks, " ")},
					&cli.StringFlag{Name: "item.name", Usage: "Its name: 100% \u202e “quoted”"},
					&cli.StringFlag{Name: "file", TakesFile: true},
					&limitedFlag{cli.StringFlag{Name: "status"}, append([]string{"", "open", "on:hold", "closed"}, attacks...)},
				}},
				{Name: "cancel", Aliases: []string{"stop"}, Usage: attacks[0], Action: refuse},
			}},
			{Name: "store:pets", Usage: attacks[1], Action: refuse},
			{Name: "hidden", Hidden: true},
			{Name: "@completion", Hidden: true, SkipFlagParsing: true, Action: PrintScript},
			{Name: "__complete", Hidden: true, SkipFlagParsing: true, Action: Complete},
		},
	}
	for index, attack := range attacks {
		root.Commands = append(root.Commands, &cli.Command{Name: attack, Usage: attack, Action: refuse})
		orders := root.Commands[0]
		orders.Commands = append(orders.Commands, &cli.Command{Name: "x" + attack, Usage: attack, Action: refuse})
		create := orders.Commands[0]
		create.Flags = append(create.Flags, &cli.StringFlag{Name: "x" + attack, Usage: attacks[index]})
	}
	return root
}

// run runs the CLI in this process and returns what it prints.
func run(t *testing.T, args ...string) string {
	t.Helper()
	var output bytes.Buffer
	root := newCommand()
	root.Writer = &output
	if err := root.Run(t.Context(), append([]string{binaryName}, args...)); err != nil {
		t.Fatal(err)
	}
	return output.String()
}

func TestComplete(t *testing.T) {
	tests := map[string]struct {
		words []string
		want  string
	}{
		"commands":                      {[]string{""}, "words\nstore:orders\tOrders\nstore:pets\t`touch pwned`\n"},
		"no words":                      {nil, "words\nstore:orders\tOrders\nstore:pets\t`touch pwned`\n"},
		"a part of a command":           {[]string{"store:o"}, "words\nstore:orders\tOrders\n"},
		"commands of a group":           {[]string{"store:orders", "c"}, "words\ncreate\tCreate an [31m order\ncancel\t$(touch pwned)\n"},
		"global flags":                  {[]string{"--fo"}, "words\n--format\tHow to print it\n"},
		"a flag of the root alone":      {[]string{"--root"}, "words\n--root-only\t\n"},
		"flags before the command":      {[]string{"--format", "json", "-r", "store:o"}, "words\nstore:orders\tOrders\n"},
		"a flag's value is no command":  {[]string{"--format", "store:orders", "store:p"}, "words\nstore:pets\t`touch pwned`\n"},
		"flags of a command":            {[]string{"store:orders", "create", "--item"}, "words\n--item.name\tIts name: 100% “quoted”\n"},
		"flags with one dash":           {[]string{"store:orders", "stop", "-r"}, "words\n-r\tNo quotes\n"},
		"a name that is not offered":    {[]string{"hid"}, "words\n"},
		"a flag that is not offered":    {[]string{"--se"}, "words\n"},
		"a path":                        {[]string{"store:orders", "create", "--file", "a"}, "files\n"},
		"a path in the same word":       {[]string{"store:orders", "create", "--file=a"}, "files\n"},
		"a value of a file":             {[]string{"store:orders", "create", "--name", "@a"}, "files\n"},
		"a value of a file, same word":  {[]string{"store:orders", "create", "--name=@a"}, "files\n"},
		"any other value":               {[]string{"store:orders", "create", "--name", "a"}, "words\n"},
		"allowed values":                {[]string{"store:orders", "create", "--status", ""}, "words\nopen\t\non:hold\t\nclosed\t\n"},
		"a part of an allowed value":    {[]string{"store:orders", "create", "--status", "o"}, "words\nopen\t\non:hold\t\n"},
		"an allowed value, same word":   {[]string{"store:orders", "create", "--status=c"}, "words\n--status=closed\t\n"},
		"an attack as an allowed value": {[]string{"store:orders", "create", "--status", "$"}, "words\n"},
		"a value of an unknown flag":    {[]string{"store:orders", "create", "--what=@a"}, "files\n"},
		"what follows --":               {[]string{"store:orders", "create", "--", "--na"}, "words\n"},
		"an attack as a command's name": {[]string{"$"}, "words\n"},
		"an attack as a flag's name":    {[]string{"store:orders", "create", "--x"}, "words\n"},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			if got := run(t, append([]string{"__complete"}, test.words...)...); got != test.want {
				t.Errorf("got  %q\nwant %q", got, test.want)
			}
		})
	}
	t.Run("inherited flags, also before a dash is typed", func(t *testing.T) {
		want := "words\n--help\tshow help\n-h\tshow help\n--format\tHow to print it\n--raw-output\tNo quotes\n-r\tNo quotes\n"
		for _, word := range []string{"-", ""} {
			if got := run(t, "__complete", "store:orders", "stop", word); got != want {
				t.Errorf("got %q", got)
			}
		}
	})
	t.Run("a long description", func(t *testing.T) {
		got := run(t, "__complete", "store:orders", "create", "--name")
		description := strings.TrimSuffix(strings.TrimPrefix(got, "words\n--name\t"), "\n")
		if length := len([]rune(description)); length != maxDescriptionLength || strings.Contains(description, "\n") {
			t.Errorf("got %d characters: %q", length, description)
		}
	})
}

func TestPrintScript(t *testing.T) {
	for shell := range scriptPaths {
		if got := run(t, "@completion", shell); !strings.Contains(got, "__complete") {
			t.Errorf("%s: got %q", shell, got)
		}
	}
	for _, args := range [][]string{{"@completion"}, {"@completion", "csh"}, {"@completion", "bash", "zsh"}} {
		root := newCommand()
		if err := root.Run(t.Context(), append([]string{binaryName}, args...)); err == nil {
			t.Errorf("%v: want an error", args)
		}
	}
}

// shellTest runs one shell on a line to complete, and returns the names it offers.
type shellTest struct {
	program string
	args    []string // before the file to run
	// toProgram returns what the shell runs, given its completion script and the line.
	toProgram func(script string, line string) string
}

// shells runs each script in its own shell. A shell that is not installed is skipped.
var shells = map[string]shellTest{
	"bash": {"bash", []string{"--norc", "--noprofile"}, func(script string, line string) string {
		// What bash sets for the words of the line, split at its own word breaks.
		return script + `
line=` + quote(line) + `
COMP_LINE=$line COMP_POINT=${#line} COMP_WORDS=()
separators='^([[:space:]]*)([:=]+|[^[:space:]:=]+)(.*)$'
while [[ $line =~ $separators ]]; do COMP_WORDS+=("${BASH_REMATCH[2]}"); line=${BASH_REMATCH[3]}; done
[[ $line ]] && COMP_WORDS+=("")
COMP_CWORD=$((${#COMP_WORDS[@]} - 1))
"$(complete -p ` + binaryName + ` | sed 's/.*-F \([^ ]*\).*/\1/')"
((${#COMPREPLY[@]})) && printf '%s\n' "${COMPREPLY[@]}"
exit 0
`
	}},
	"zsh": {"zsh", []string{"-f"}, func(script string, line string) string {
		// The completion system needs a terminal, so what the script uses of it is replaced.
		return `
compdef() { completer=$1 }
_files() { print -r files:$PREFIX }
compset() { while [[ $1 != *[*@]* ]]; do shift; done; PREFIX=${PREFIX#${~1}} }
compadd() { print -rl -- "${(@P)@[-1]}" }
` + script + `
line=` + quote(line) + `
words=("${(@)${(z)line}}")
[[ $line == *' ' ]] && words+=("")
CURRENT=${#words} PREFIX=${words[-1]}
$completer
exit 0
`
	}},
	"fish": {"fish", []string{"--no-config"}, func(script string, line string) string {
		return script + "\ncomplete -C " + quote(line) + " | string replace -r '\\t.*' ''\nexit 0\n"
	}},
	"pwsh": {"pwsh", []string{"-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"}, func(script string, line string) string {
		return script + "\n$line = '" + strings.ReplaceAll(line, "'", "''") + "'\n" +
			"[System.Management.Automation.CommandCompletion]::CompleteInput($line, $line.Length, $null).CompletionMatches | ForEach-Object { $_.CompletionText }\n"
	}},
}

// quote quotes a text for bash, zsh and fish.
func quote(text string) string { return "'" + strings.ReplaceAll(text, "'", `'"'"'`) + "'" }

// findShell returns the path of a shell, or skips the test.
func findShell(t *testing.T, name string) string {
	t.Helper()
	path, err := exec.LookPath(name)
	if err != nil && name == "pwsh" {
		path, err = exec.LookPath("powershell")
	}
	// Windows has a `bash` that starts another system.
	if err != nil || runtime.GOOS == "windows" && strings.Contains(strings.ToLower(path), "system32\\bash") {
		t.Skipf("%s is not installed", name)
	}
	return path
}

func TestScriptsInTheirShells(t *testing.T) {
	directory := t.TempDir()
	installSelf(t, directory)
	for shell, test := range shells {
		t.Run(shell, func(t *testing.T) {
			path := findShell(t, shell)
			script := strings.ReplaceAll(run(t, "@completion", shell), "{{binary}}", binaryName)
			workDirectory := t.TempDir()
			if err := os.WriteFile(filepath.Join(workDirectory, "data.txt"), nil, 0o600); err != nil {
				t.Fatal(err)
			}
			complete := func(line string) []string {
				program := filepath.Join(directory, "program.ps1")
				if err := os.WriteFile(program, []byte(test.toProgram(script, line)), 0o600); err != nil {
					t.Fatal(err)
				}
				command := exec.Command(path, append(slices.Clone(test.args), program)...)
				command.Dir = workDirectory
				command.Env = append(os.Environ(), "PATH="+directory+string(os.PathListSeparator)+os.Getenv("PATH"), "HOME="+workDirectory)
				var stderr bytes.Buffer
				command.Stderr = &stderr
				output, err := command.Output()
				if err != nil || stderr.Len() > 0 {
					t.Fatalf("%q: %v: %s", line, err, stderr.String())
				}
				return strings.Fields(string(output))
			}

			// Bash inserts only what follows the last colon.
			prefix := "store:"
			if shell == "bash" {
				prefix = ""
			}
			expect := func(line string, want ...string) {
				t.Helper()
				got := complete(line)
				slices.Sort(got)
				slices.Sort(want)
				if !slices.Equal(got, want) {
					t.Errorf("%q: got %q, want %q", line, got, want)
				}
			}
			expect(binaryName+" store:o", prefix+"orders")
			expect(binaryName+" store:", prefix+"orders", prefix+"pets")
			expect(binaryName+" ", "store:orders", "store:pets")
			expect(binaryName+" store:orders ", "create", "cancel")
			expect(binaryName+" --format json store:orders c", "create", "cancel")
			expect(binaryName+" --format=json store:orders create --item", "--item.name")
			expect(binaryName+" --format '$(touch pwned)' store:orders create --item", "--item.name")
			expect(binaryName+" --format \"$(New-Item pwned)\" store:orders create --item", "--item.name")
			// Bash inserts only what follows the equals sign, too.
			prefix = "--status="
			if shell == "bash" {
				prefix = ""
			}
			expect(binaryName+" store:orders create --status c", "closed")
			expect(binaryName+" store:orders create --status=o", prefix+"open", prefix+"on:hold")
			expect(binaryName+" store:orders create --status=", prefix+"open", prefix+"on:hold", prefix+"closed")
			for _, line := range []string{"store:orders create --status ", "$", "`", ";", "store:orders x", "store:orders create --x", "store:orders create --name "} {
				for _, name := range complete(binaryName + " " + line) {
					if strings.Contains(name, "pwned") {
						t.Errorf("%q offers %q", line, name)
					}
				}
			}
			switch shell {
			case "zsh":
				expect(binaryName+" store:orders create --file=da", "files:da")
				expect(binaryName+" store:orders create --name @da", "files:da")
			case "fish":
				expect(binaryName+" store:orders create --file=da", "--file=data.txt")
				expect(binaryName+" store:orders create --name @da", "@data.txt")
			}

			files, err := os.ReadDir(workDirectory)
			if err != nil {
				t.Fatal(err)
			}
			for _, file := range files {
				if strings.Contains(file.Name(), "pwned") {
					t.Fatal("a text of the API ran in the shell")
				}
			}
		})
	}
}

// installSelf copies this program to a directory as the CLI.
func installSelf(t *testing.T, directory string) {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	program, err := os.ReadFile(self)
	if err != nil {
		t.Fatal(err)
	}
	name := binaryName
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	if err := os.WriteFile(filepath.Join(directory, name), program, 0o700); err != nil {
		t.Fatal(err)
	}
}
