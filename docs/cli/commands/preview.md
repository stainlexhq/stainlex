---
title: stainlex preview
description: "Show what the working tree changes against a base: diagnostics delta, SDK diff and breaking changes."
order: 2
group: Build and release
---

# stainlex preview

<!-- generated:start -->
Builds the base revision and the working tree offline, and shows the diagnostics your change introduced and fixed, the SDK diff and the breaking changes. Use it before you open a pull request.

**Usage**

```sh
stainlex preview [flags]
```

**Flags**

- `--base <rev>`

  the revision built as the baseline (default: the merge base of HEAD and the config's publish.release.branch, else origin/HEAD)

- `--watch`

  preview again after every change to the config and spec files (not $ref files or custom code)

- `--skip-unsupported`

  leave out each method or model a target cannot write yet, with an Unsupported/Skipped warning each, instead of not building the target

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `preview` tool of [`stainlex mcp`](mcp.md), served with `--allow remote`.
<!-- generated:end -->

## Rules

- `--base` defaults to the merge base of `HEAD` and the config's `publish.release.branch`, or else `origin/HEAD`.
- `--watch` previews again after every settled change to a config or spec file. It does not watch `$ref` files or custom code.
- `--watch` takes `--format jsonl` or `pretty`. It refuses `--format json`.
- A missing spec, an unknown base or a build that produces no SDK exits 2.
- Unlike `diff`, which raises them only on request, `preview` always raises the breaking-change diagnostics.
- `--skip-unsupported` builds both sides as `build --skip-unsupported` does: each method or model a target cannot write yet is left out, with one `Unsupported/Skipped` warning each.

## Examples

**Preview against HEAD**

```sh
$ stainlex preview --base HEAD
```

```text
Previewing the working tree against HEAD.
Diagnostics introduced (1):
  note Endpoint/NotConfigured openapi.yml:7:5 /paths/~1accounts~1{account_id}/get
  get /accounts/{account_id} is not bound to any method in the config, so no code is generated for it.
Diagnostics fixed (1):
  note Endpoint/NotConfigured openapi.yml:46:5 /paths/~1internal~1health/get
  get /internal/health is not bound to any method in the config, so no code is generated for it.
additive added typescript:Acme.Accounts#health
breaking removed typescript:Acme.Accounts#retrieve
…
3 diagnostic(s), 0 acknowledged; the run failed.
```

**Watch with JSON**

```sh
$ stainlex preview --watch --format json
```

```text
error: preview --watch cannot print --format json, one document for several runs; use --format jsonl.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The preview ran and nothing is at or above `--fail-on`. |
| 1 | The diff failed, or an introduced diagnostic is at or above `--fail-on`. |
| 2 | Invalid usage, a missing spec or an unknown base. |
| 3 | Internal error. |
| 130, 143 | Interrupted during `--watch`. |

## JSON output

`--format json` prints `schemaVersion`, `isFailing`, `base`, `diagnostics` (`introduced` and `fixed`) and `breaking`, a diff document. Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex diff`](diff.md)
- [`stainlex lint`](lint.md)
- [`stainlex build`](build.md)
- [Output formats](../output-formats.md)
