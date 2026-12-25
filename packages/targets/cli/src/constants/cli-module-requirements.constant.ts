import type { IGoModuleRequirement } from '@stainlex/target-go/naming';

/**
 * The third-party modules a generated CLI's `go.mod` requires (D202), at the versions the newest
 * admissible Stainless CLI pins: stainless-api-cli 7840ca6 (`go.mod:5-68`), minus its hand-only
 * dependencies (glamour, huh, aurora, pkg/browser, x/mod and what only they need) and its own SDK,
 * which the module identity adds (M10 task 795). The direct requirements are the modules the fixed
 * runtime and the generated commands import (`internal/*`, `pkg/cmd/cmd.go`, `cmdutil*.go`,
 * `flagoptions.go` and the generated `*_test.go`, design appendix A.11 and A.35); the rest are
 * indirect. The set is what `go mod tidy` keeps for those imports on the seeded module cache
 * (`tools/seeds/go-modules.txt`): it drops S's `golang.org/x/term` and marks `charmbracelet/x/ansi`
 * indirect, because only S's hand-written code imports them. Direct requirements first, each block
 * sorted by path, as `go mod tidy` writes `go.mod`.
 *
 * A pin refresh bumps this list, `cliModuleSums` and the seed together in one task (D202, R-5).
 */
export const cliModuleRequirements: readonly IGoModuleRequirement[] = [
  {
    path: 'github.com/charmbracelet/bubbles',
    version: 'v0.21.1-0.20250623103423-23b8fd6302d7',
    isIndirect: false,
  },
  { path: 'github.com/charmbracelet/bubbletea', version: 'v1.3.10', isIndirect: false },
  {
    path: 'github.com/charmbracelet/lipgloss',
    version: 'v1.1.1-0.20250404203927-76690c660834',
    isIndirect: false,
  },
  { path: 'github.com/charmbracelet/x/term', version: 'v0.2.2', isIndirect: false },
  { path: 'github.com/goccy/go-yaml', version: 'v1.19.2', isIndirect: false },
  { path: 'github.com/itchyny/json2yaml', version: 'v0.1.4', isIndirect: false },
  { path: 'github.com/muesli/reflow', version: 'v0.3.0', isIndirect: false },
  { path: 'github.com/stretchr/testify', version: 'v1.11.1', isIndirect: false },
  { path: 'github.com/tidwall/gjson', version: 'v1.18.0', isIndirect: false },
  { path: 'github.com/tidwall/pretty', version: 'v1.2.1', isIndirect: false },
  { path: 'github.com/urfave/cli-docs/v3', version: 'v3.1.0', isIndirect: false },
  { path: 'github.com/urfave/cli/v3', version: 'v3.6.2', isIndirect: false },
  { path: 'golang.org/x/sys', version: 'v0.40.0', isIndirect: false },
  { path: 'github.com/aymanbagabas/go-osc52/v2', version: 'v2.0.1', isIndirect: true },
  { path: 'github.com/charmbracelet/colorprofile', version: 'v0.4.1', isIndirect: true },
  { path: 'github.com/charmbracelet/x/ansi', version: 'v0.11.4', isIndirect: true },
  { path: 'github.com/charmbracelet/x/cellbuf', version: 'v0.0.14', isIndirect: true },
  { path: 'github.com/clipperhouse/displaywidth', version: 'v0.8.0', isIndirect: true },
  { path: 'github.com/clipperhouse/stringish', version: 'v0.1.1', isIndirect: true },
  { path: 'github.com/clipperhouse/uax29/v2', version: 'v2.4.0', isIndirect: true },
  { path: 'github.com/cpuguy83/go-md2man/v2', version: 'v2.0.7', isIndirect: true },
  { path: 'github.com/davecgh/go-spew', version: 'v1.1.1', isIndirect: true },
  {
    path: 'github.com/erikgeiser/coninput',
    version: 'v0.0.0-20211004153227-1c3628e74d0f',
    isIndirect: true,
  },
  { path: 'github.com/lucasb-eyer/go-colorful', version: 'v1.3.0', isIndirect: true },
  { path: 'github.com/mattn/go-isatty', version: 'v0.0.20', isIndirect: true },
  { path: 'github.com/mattn/go-localereader', version: 'v0.0.1', isIndirect: true },
  { path: 'github.com/mattn/go-runewidth', version: 'v0.0.19', isIndirect: true },
  {
    path: 'github.com/muesli/ansi',
    version: 'v0.0.0-20230316100256-276c6243b2f6',
    isIndirect: true,
  },
  { path: 'github.com/muesli/cancelreader', version: 'v0.2.2', isIndirect: true },
  { path: 'github.com/muesli/termenv', version: 'v0.16.0', isIndirect: true },
  { path: 'github.com/pmezard/go-difflib', version: 'v1.0.0', isIndirect: true },
  { path: 'github.com/rivo/uniseg', version: 'v0.4.7', isIndirect: true },
  { path: 'github.com/russross/blackfriday/v2', version: 'v2.1.0', isIndirect: true },
  { path: 'github.com/tidwall/match', version: 'v1.2.0', isIndirect: true },
  {
    path: 'github.com/xo/terminfo',
    version: 'v0.0.0-20220910002029-abceb7e1c41e',
    isIndirect: true,
  },
  { path: 'golang.org/x/text', version: 'v0.33.0', isIndirect: true },
  { path: 'gopkg.in/yaml.v3', version: 'v3.0.1', isIndirect: true },
];
