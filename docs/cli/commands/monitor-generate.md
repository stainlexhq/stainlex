---
title: stainlex monitor generate
description: "Write starter checks from the SDK model, never over a file."
order: 5
group: Monitor
---

# stainlex monitor generate

<!-- generated:start -->
Write starter smoke checks from the SDK model. Use it to get a first set of checks to edit. It is deterministic and uses no language model. It never overwrites a file.

**Usage**

```sh
stainlex monitor generate [flags]
```

**Flags**

- `--out <dir>`

  the directory the checks are written to (default: `monitors/generated`)

- `--dry-run`

  list the files that would be written and write none

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `monitor_generate` tool of [`stainlex mcp`](mcp.md), served with `--allow write --toolsets monitor`.
<!-- generated:end -->

## Rules

- Requires a config and a spec that build. Name them with `--config` and `--spec`, or let stainlex find them. Otherwise it raises a `Monitor/ApiModelUnavailable` error.
- Refuses to overwrite a file: `Monitor/ImportTargetExists`.
- Leaves out a method it cannot call, with a `Monitor/GenerateMethodSkipped` warning. A warning does not fail the run.
- With `--dry-run` it lists the files and writes none.

## Examples

Look first:

```sh
$ stainlex monitor generate --dry-run
Would write monitors/generated/cards.monitor.yml
warning Monitor/GenerateMethodSkipped
  cards.retrieve was left out: card_id has no example, and no list whose items have an id gives one to take it from.
warning Monitor/GenerateMethodSkipped
  accounts.cards.list was left out: it needs a path parameter.
```

Write the check files, then run the command again:

```sh
$ stainlex monitor generate
Wrote monitors/generated/cards.monitor.yml
warning Monitor/GenerateMethodSkipped
  …
$ stainlex monitor generate
error Monitor/ImportTargetExists
  cards.monitor.yml already exists and was not overwritten. Move it or choose another directory.
warning Monitor/GenerateMethodSkipped
  …
```

The SDK model cannot be built:

```sh
$ stainlex monitor generate --spec nothere.yml
error Monitor/ApiModelUnavailable
  The SDK model could not be built, so no checks were generated. Fix the config or spec errors reported above.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The files were written, or listed under `--dry-run`. |
| 1 | A `Monitor/*` error: the model could not be built, or a file exists. |
| 2 | Invalid usage. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints the write outcome `{plannedPaths, writtenPaths, diagnostics, isFailing}`. There is no published schema.

## See also

- [API monitoring CLI quickstart](../quickstarts/monitor.md)
- [`monitor run`](monitor-run.md)
- [`monitor bundle`](monitor-bundle.md)
- [How to write a step](../../agents/monitor-steps.md)
