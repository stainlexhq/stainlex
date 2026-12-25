---
title: stainlex migrate
description: "Report how every key of an existing stainless.yml and every spec extension is handled."
order: 1
group: Migrate
---

# stainlex migrate

<!-- generated:start -->
Reads an existing `stainless.yml` and spec and reports how stainlex handles every config key and every spec extension: honoured, renamed, unsupported and so on. With `--check-export` it also checks that your Stainless export is complete. Use it first when you move a project from Stainless.

**Usage**

```sh
stainlex migrate [flags]
```

**Flags**

- `--out <dir>`

  also write migration-report.md and migration-report.json to <dir>

- `--write`

  also rewrite the config: rename targets.node to targets.typescript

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
- `--write` rewrites the config to rename `targets.node` to `targets.typescript`, and prints `migrate --write applied: nodeTarget` to stderr for each rewrite.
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
| 2 | Invalid usage, such as a flag that needs `--check-export`, or a missing spec. |
| 3 | Internal error. |

## JSON output

`--format json` prints the report with `schemaVersion`, `inputs`, `editions`, `summary`, `keys`, `extensions`, `findings`, `hostedServices`, `nextSteps` and `result`. Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex adopt`](adopt.md)
- [`stainlex build`](build.md)
- [`stainlex lint`](lint.md)
- [Output formats](../output-formats.md)
