---
title: stainlex init
description: "Write a first config guessed from the spec, never over a file, and lint it."
order: 1
group: Get started
---

# stainlex init

<!-- generated:start -->
Guesses a first config from your OpenAPI spec and writes `stainlex.yml` and `.stainlex/workspace.json`, then lints the result. Use it to start a project. It never overwrites a file: a second run writes `stainlex.init.yml` beside the first and prints the difference.

**Usage**

```sh
stainlex init [flags]
```

**Flags**

- `--org <name>`

  the name organization.name and the read_env prefix take (default: the spec's title)

- `--target <target>`

  a target to enable, with its output_path; repeatable (default: typescript)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `init` tool of [`stainlex mcp`](mcp.md), served with `--allow write`.
<!-- generated:end -->

## Rules

- Takes no `--config`, because it writes a config and does not read one. Name the spec with `--spec`.
- `--target <name>` is repeatable and names the targets the config enables: `typescript`, `python` or `go`. Without it, only `typescript` is enabled. Python and Go are opt-in because a config guessed from a real spec can still hit shapes their writers do not write yet; run `stainlex lint` and read what it reports. A name stainlex has no writer for exits 2 before anything is written.
- Each enabled target gets an `output_path` of `sdks/<target>` in `.stainless/workspace.json`, under `targets.<target>.output_path`. It is where `build` writes that target; edit it there. Where a config already exists, no workspace file is written, so set the paths yourself.
- Needs a spec: `--spec`, `openapi_spec` in `.stainless/workspace.json`, or an `openapi.yml` or `openapi.json` in the working directory.
- `--format pretty` lists the files written, then the lint output. Any other format prints the same document as `lint`.

## Examples

**Write a first config**

```sh
$ stainlex init --org acme
```

```text
Wrote stainlex.yml
Wrote .stainless/workspace.json
warning Config/NormalizerV2Unverified stainlex.yml:5:1 edition
  The V2 normalizer, which edition 2026-05-06 switches on, implements every documented difference from V1, but undocumented differences may remain.
  fix: Review the generated diff before releasing, or set settings.normalizer: v1 to opt out.
…
4 diagnostic(s); the run succeeded.
```

**Enable Python and Go as well**

```sh
$ stainlex init --target typescript --target python --target go
```

```text
Wrote stainlex.yml
Wrote .stainless/workspace.json
…
```

`.stainless/workspace.json` then holds `sdks/typescript`, `sdks/python` and `sdks/go` as the three `output_path` values.

**Run it again in the same directory**

```sh
$ stainlex init --org acme
```

```text
Wrote stainlex.init.yml
--- stainlex.yml
+++ stainlex.init.yml
…
```

**Pass a config by mistake**

```sh
$ stainlex init --config stainless.yml
```

```text
error: init writes a config and does not read one, so it takes no --config; name the spec with --spec.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The files were written and the lint found nothing at or above `--fail-on`. |
| 1 | The lint found a diagnostic at or above `--fail-on`. |
| 2 | Invalid usage, such as `--config`, or no spec found. |
| 3 | Internal error. |

## JSON output

`--format json` prints the same document as [`lint`](lint.md). Print its schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex lint`](lint.md)
- [`stainlex workspace init`](workspace-init.md)
- [`stainlex build`](build.md)
- [Exit codes](../exit-codes.md)
