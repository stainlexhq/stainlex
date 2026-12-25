---
title: stainlex migrate
description: "Preview moving an existing Stainless, Fern, Speakeasy or Mintlify project to stainlex.yml; --write applies it, the same as init."
order: 1
group: Migrate
---

# stainlex migrate

<!-- generated:start -->
Previews moving an existing Stainless, Fern, Speakeasy or Mintlify project to `stainlex.yml`: every file the import would write, move or remove, and the steps left outside the repository. Use it first when you move a project to stainlex. It also reports how stainlex handles every config key and spec extension. Without `--write` it changes nothing. With `--write` it applies the import, exactly as `stainlex init` does: it moves and removes files, only when git can restore each of them, and it prints the commands that undo it. With `--check-export` it also checks that your Stainless export is complete.

**Usage**

```sh
stainlex migrate [flags]
```

**Flags**

- `--out <dir>`

  also write migration-report.md and migration-report.json to <dir>

- `--write`

  apply the import, exactly as init does: write stainlex.yml, move and remove the source files

- `--from <source>`

  the kind of project to import; without it, stainlex detects the project

  Choices: stainless, fern, speakeasy, mintlify

- `--api <name>`

  the API to import, when the project holds several

- `--org <name>`

  the name organization.name and the read_env prefix take (default: the project's, else the spec's title)

- `--target <target>`

  a target to enable, with its output_path; repeatable (default: the project's, else typescript)

- `--allow-dirty`

  copy each file the import moves, deletes or overwrites to .stainlex/backup/ first, and change it even when git cannot restore it

- `--check-export`

  also check the Stainless export: the config, the spec, the mirrors, open conflict PRs and the release snapshot

- `--repo <path>`

  a mirrored SDK repository (git clone --mirror) to check with --check-export; repeatable

- `--config-repo <path>`

  the repository the config was cloned from, to check its history with --check-export

- `--transformed-spec <path>`

  the exported transformed spec, checked by --check-export (location UNCONFIRMED)

- `--build-record <path>`

  the exported build record, checked by --check-export (location UNCONFIRMED)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `migrate` tool of [`stainlex mcp`](mcp.md), served by default.
<!-- generated:end -->

## Rules

- `--repo`, `--config-repo`, `--transformed-spec` and `--build-record` require `--check-export`.
- `--out <dir>` also writes `migration-report.md` and `migration-report.json`. It creates the directory and still prints the report to stdout.
- `--out` files are written even when the command exits 1.
- Without `--write` nothing is written, apart from the `--out` reports. The import is still checked as `init` checks it, so a preview that passes is an import that will.
- `--api`, `--target` and `--org` mean what they do for `init`.
- `--write` applies the import and prints the commands that undo it to stderr. It refuses, with exit 2, when git could not restore a file it would change; commit or stash first, or pass `--allow-dirty`.
- `--allow-dirty` requires `--write`. It copies each touched file to `.stainlex/backup/` first.
- `--from <source>` also previews a Fern, Speakeasy or Mintlify project beside an existing `stainlex.yml`. `--write` never writes such an import over it.
- With no project to import, the report says `Nothing to migrate`.
- `--format pretty` prints the Markdown report. `--format json` prints the report as JSON.
- A missing spec exits 2.
- `--check-export` never fetches. In a partial clone (`git clone --filter`), needing a file that was never downloaded exits 1 and names the command that completes the clone.

## Examples

**Report on the working directory**

```sh
$ stainlex migrate
```

```text
# stainlex migrate report
## Files
The stainless import would change these files.
- move `stainless.yml` to `stainlex.yml`
- move `.stainless/workspace.json` to `.stainlex/workspace.json`
## Outside the repository
…
## Inputs
- Config: `stainless.yml` (found by: the workspace file's stainless_config)
- Workspace file: `.stainless/workspace.json`
- Hosted project: none
- Specs: `openapi.yml`
…
## Summary
…
## Next steps
…
Result: PASSED (0 errors, 0 warnings)
```

**Check the export without any mirror**

```sh
$ stainlex migrate --check-export
```

```text
…
Result: PASSED with warnings (0 errors, 2 warnings)
```

**Pass a mirror without --check-export**

```sh
$ stainlex migrate --repo x
```

```text
error: --repo, --config-repo, --transformed-spec and --build-record need --check-export.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | No unsuppressed Error or Fatal. Warnings and notes do not fail the run. |
| 1 | An unsuppressed Error or Fatal, or no config or spec could be read. |
| 2 | Invalid usage, such as a flag that needs `--check-export`, a missing spec, or files git could not restore under `--write`. |
| 3 | Internal error. |

## JSON output

`--format json` prints the report with `schemaVersion`, `inputs`, `editions`, `summary`, `keys`, `extensions`, `findings`, `hostedServices`, `nextSteps`, `result` and `import` (the planned or applied import, or `null`). Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex adopt`](adopt.md)
- [`stainlex build`](build.md)
- [`stainlex lint`](lint.md)
- [Output formats](../output-formats.md)
