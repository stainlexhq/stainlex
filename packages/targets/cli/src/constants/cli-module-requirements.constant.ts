import type { IGoModuleRequirement } from '@stainlex/target-go/naming';

/**
 * The third-party modules a generated CLI's `go.mod` requires (D202), at the versions the newest
 * admissible Stainless CLI pins: stainless-api-cli 7840ca6 (`go.mod:5-68`). The direct requirements are
 * the modules the fixed runtime and the generated commands import; the rest are indirect. The set is
 * exactly what `go mod tidy` keeps for them, which `cli-runtime.process.spec.ts` checks on the seeded
 * module cache. The Go SDK is added by the module identity (M10 task 795). Direct requirements first,
 * each block sorted by path, as `go mod tidy` writes `go.mod`.
 *
 * Unlike the pin, no terminal UI library is among them: `bubbletea` questions the terminal when a program
 * starts, which costs every command 5 seconds where nothing answers (ruling R55). The explorer has a
 * screen loop of its own.
 *
 * A pin refresh bumps this list, `cliModuleSums` and the seed together in one task (D202, R-5).
 */
export const cliModuleRequirements: readonly IGoModuleRequirement[] = [
  { path: 'github.com/charmbracelet/x/term', version: 'v0.2.2', isIndirect: false },
  { path: 'github.com/goccy/go-yaml', version: 'v1.19.2', isIndirect: false },
  { path: 'github.com/itchyny/json2yaml', version: 'v0.1.4', isIndirect: false },
  { path: 'github.com/mattn/go-runewidth', version: 'v0.0.19', isIndirect: false },
  { path: 'github.com/muesli/reflow', version: 'v0.3.0', isIndirect: false },
  { path: 'github.com/tidwall/gjson', version: 'v1.18.0', isIndirect: false },
  { path: 'github.com/tidwall/pretty', version: 'v1.2.1', isIndirect: false },
  { path: 'github.com/urfave/cli-docs/v3', version: 'v3.1.0', isIndirect: false },
  { path: 'github.com/urfave/cli/v3', version: 'v3.6.2', isIndirect: false },
  { path: 'golang.org/x/sys', version: 'v0.40.0', isIndirect: false },
  { path: 'github.com/clipperhouse/stringish', version: 'v0.1.1', isIndirect: true },
  { path: 'github.com/clipperhouse/uax29/v2', version: 'v2.4.0', isIndirect: true },
  { path: 'github.com/cpuguy83/go-md2man/v2', version: 'v2.0.7', isIndirect: true },
  { path: 'github.com/russross/blackfriday/v2', version: 'v2.1.0', isIndirect: true },
  { path: 'github.com/tidwall/match', version: 'v1.2.0', isIndirect: true },
];
