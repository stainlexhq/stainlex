---
title: stainlex diff
description: "Diff the SDK public surface between two revisions of the spec and config."
order: 3
group: Build and release
---

# stainlex diff

<!-- generated:start -->
Builds two revisions of the repository that holds the spec and the config, and prints what changed in the SDK's public surface and in the SDK model. `head` defaults to the working tree. Use `--breaking` to turn breaking changes into diagnostics and to compile the baseline tests against the new output.

**Usage**

```sh
stainlex diff <base> [head] [flags]
```

**Arguments**

- `base`: the revision built as the baseline
- `head`: the revision built as the new side (default: the working tree)

**Flags**

- `--breaking`

  raise Breaking/* diagnostics and run the baseline compile check

- `--sdk-repo <dir>`

  the SDK repository whose baseline tests the compile check uses (default: the base build's own tests)

- `--offline`

  use no network: check each SDK only with what is already in the cache, installing nothing (Python's uv venv and pinned pyright, Go's modules and toolchain); a target whose environment is not cached fails

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `diff` tool of [`stainlex mcp`](mcp.md), served by default. Below `--allow remote` it always runs with `--offline`.
<!-- generated:end -->

## Rules

- Run it inside a git repository. An unknown revision exits 2.
- Without `--breaking`, `diff` prints `breaking` lines but exits 0, because it raises no `Breaking/*` diagnostics.
- A changed timeout or retry default is printed as `changed default client.timeoutMs: 60000 to 30000`. The code of your users still compiles, so it has no verdict and never fails the run.
- With `--breaking`, an unacknowledged break is an Error, and the command exits 1. Breaks acknowledged in `diagnostics.ignored` do not fail it.
- `--sdk-repo` names the repository whose baseline tests the compile check uses. The default is the base build's own tests.
- For Python, the baseline check type-checks with the pinned pyright in the same cached uv environment `build` uses; it never uses a `pyright` on `PATH`. Before checking, it imports `pytest`, `respx` and `pytest_asyncio` there, and a missing one is a `Toolchain/TestDependencyMissing` Error.
- `--offline` uses no network, as `build --offline` does: that environment, and Go's modules and toolchain, come only from the cache. A side whose checks need something that is not cached does not build, and the error says what to install.
- `--offline` never lets git fetch. In a partial clone (`git clone --filter`), needing a file that was never downloaded exits 1 and names the command that completes the clone.
- It runs no program the repository's git config names: no hook, fsmonitor, external diff or textconv. Content filters such as Git LFS run online only. With `--offline`, a file kept in Git LFS is read as its pointer in an older revision, and a config or spec read that way is an error that says so.
- The `cli` target is built but not compared, because stainlex cannot read its commands and flags yet. The run says so with the warning `Breaking/DetectionNotRun`. Its commands follow the `go` target, so read the changes of that target.
- A side that does not build, or a missing toolchain, exits 2.

## Examples

**Diff the working tree against HEAD**

```sh
$ stainlex diff HEAD
```

```text
additive added typescript:Acme.Accounts#health
breaking removed typescript:Acme.Accounts#retrieve
additive added typescript:Acme.accounts.health
breaking removed typescript:Acme.accounts.retrieve
0 diagnostic(s), 0 acknowledged; the run succeeded.
```

**Fail on breaking changes**

```sh
$ stainlex diff HEAD --breaking
```

```text
additive added typescript:Acme.Accounts#health
breaking removed typescript:Acme.Accounts#retrieve
…
Checked 5 baseline test file(s) of typescript.
error Breaking/BaselineTestFailed [typescript]
  The baseline test tests/api-resources/accounts.test.ts (symbol retrieve) no longer type-checks against the new output: TS2339: Property 'retrieve' does not exist on type 'Accounts'.
…
3 diagnostic(s), 0 acknowledged; the run failed.
```

**Name a revision that does not exist**

```sh
$ stainlex diff nosuchrev
```

```text
error: No commit 'nosuchrev' in the git repository <dir>.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | No diagnostic at or above `--fail-on`. |
| 1 | A diagnostic at or above `--fail-on`, such as an unacknowledged break under `--breaking`. |
| 2 | Invalid usage, an unknown revision, a side that does not build or a missing toolchain. |
| 3 | Internal error. |

## JSON output

`--format json` prints `schemaVersion`, `isFailing`, `base`, `head`, `targets`, `modelDiff`, `baselines`, `diagnostics` and `acknowledged`. Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex preview`](preview.md)
- [`stainlex build`](build.md)
- [`stainlex release status`](release-status.md)
- [Output formats](../output-formats.md)
