---
title: Global flags
description: "The flags every stainlex command takes, before or after the command."
order: 2
---

# Global flags

<!-- generated:start -->
**Flags**

- `-V, --version`

  output the version number

  Built in to commander.

- `--spec <path>`

  an OpenAPI spec to read instead of the workspace file's or the openapi.yml or openapi.json in the working directory; repeat it for several specs

- `--allow-remote-refs`

  fetch remote $ref documents over HTTPS

- `--config <path>`

  the config file to read instead of the workspace file's or the stainlex.yml in the working directory

- `--format <format>`

  how results are printed: jsonl is for lint --watch, preview --watch and monitor daemon only, and junit for monitor run only (default: `pretty`)

  Choices: pretty, json, jsonl, junit

- `--fail-on <severity>`

  the lowest diagnostic severity that fails the run with exit 1, or never to not fail on diagnostics (default: `error`)

  Choices: never, note, warning, error, fatal

- `--verbose`

  report each discovery step and the resolved editions as notes

- `--debug`

  print the stack trace of an internal error and each diagnostic's detail (owner, phase and evidence)

- `-h, --help`

  display help for command

  Built in to commander.
<!-- generated:end -->

## How global flags combine with command flags

- A global flag works before or after the command. `stainlex --format json lint` and `stainlex lint --format json` are the same run.
- `--spec` is repeatable: `--spec a.yml --spec b.yml` reads both. Without it, stainlex uses the spec named by the workspace file, then `openapi.yml` or `openapi.json` in the working directory.
- `--config` replaces the config the workspace file names. Without either, stainlex reads `stainlex.yml` in the working directory. `--config stainless.yml` reads a config that is not moved yet, with a warning; [`stainlex init`](commands/init.md) moves it.
- `--format` picks how the result is printed. `jsonl` is only for `lint --watch`, `preview --watch` and `monitor daemon`. `junit` is only for `monitor run`. Any other use exits 2 before the command starts. See [Output formats](output-formats.md).
- `--fail-on` sets the lowest severity that makes a run exit 1. `never` ignores diagnostics. Severities run `note`, `warning`, `error`, `fatal`. An invalid value exits 2. See [Exit codes](exit-codes.md).
- `--verbose` adds notes that report each discovery step and the resolved editions.
- `--debug` prints the stack trace of an internal error (exit 3), and prints each diagnostic's `detail` line under its message: who owns the gap, in which phase, and the evidence behind it. See [Output formats](output-formats.md#diagnostic-detail).
- `--version` and `--help` print and exit 0.
- `--allow-remote-refs` lets stainlex fetch remote `$ref` documents over HTTPS. It is off by default.
- Two commands read the global flags in a special way: `init` refuses `--config`, because it writes one, and `adopt` takes `--spec` and `--config` together or not at all.
