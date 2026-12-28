---
title: stainlex lint
description: "Load the config and spec and print diagnostics only."
order: 2
group: Get started
---

# stainlex lint

<!-- generated:start -->
Loads the config and the spec, runs the diagnostic pass and prints the diagnostics. It generates nothing. Use it while you edit the config, and in CI to fail a change that adds findings.

**Usage**

```sh
stainlex lint [flags]
```

**Flags**

- `--watch`

  lint again after every change to the files the last run read

- `--fix`

  apply the machine-applicable patches to the config file (never a spec file), then lint again

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `lint` tool of [`stainlex mcp`](mcp.md), served by default.
<!-- generated:end -->

## Rules

- `--watch` lints again after every change to a file the last run read, until you interrupt it.
- `--watch` takes `--format jsonl` or `pretty`. It refuses `--format json`, because that is one document for several runs.
- `--fix` applies machine-applicable patches to the config file, never to a spec, then lints again.
- `--fix` prints one line for each patch it applied, such as ``added `readme: {}` (Config/DefaultApplied)``, before the diagnostics. With `--format json` they are listed under `applied`.
- `--watch` and `--fix` combine.
- A `$ref` that points at nothing in the spec is `OAS/ReferenceNotFound`. It is an error when the SDK needs it, and a warning when it sits in a part of the spec that no method uses.

## Examples

**Lint the working directory**

```sh
$ stainlex lint
```

```text
note Endpoint/NotConfigured openapi.yml:46:5 /paths/~1internal~1health/get
  get /internal/health is not bound to any method in the config, so no code is generated for it.
1 diagnostic(s); the run succeeded.
```

**Fail on notes**

```sh
$ stainlex lint --fail-on note
```

```text
note Endpoint/NotConfigured openapi.yml:46:5 /paths/~1internal~1health/get
  get /internal/health is not bound to any method in the config, so no code is generated for it.
1 diagnostic(s); the run failed.
```

**Name a config**

```sh
$ stainlex --config broken.yml lint
```

```text
error Endpoint/NotFound broken.yml:11:7 resources.accounts.methods.retrieve
  get /accounts/{nope} is not an endpoint in the spec.
…
3 diagnostic(s); the run failed.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | No diagnostic at or above `--fail-on` (default `error`). |
| 1 | A diagnostic at or above `--fail-on`. |
| 2 | Invalid usage, or no config or spec found. |
| 3 | Internal error. |
| 130, 143 | Interrupted during `--watch`. |

## JSON output

`--format json` prints one document with `schemaVersion`, `isFailing`, `diagnostics`, `writtenTargets`, `failedTargets`, `skipped` (always empty for `lint`) and `error`. Under `--watch --format jsonl` it prints one such document per line, per run. Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex init`](init.md)
- [`stainlex build`](build.md)
- [`stainlex preview`](preview.md)
- [Global flags](../global-flags.md)
- [Output formats](../output-formats.md)
