---
title: stainlex build
description: "Build every enabled target and run its checks."
order: 1
group: Build and release
---

# stainlex build

Runs the full pipeline for every enabled target: emit, format, lint and test. Each SDK is written to its output path. With `--integrate`, each SDK is committed onto the `generated` branch of the clone at its `output_path` instead.

<!-- generated:start -->
**Usage**

```sh
stainlex build [flags]
```

**Flags**

- `--target <target>`

  build only this enabled target, and with --integrate integrate only it; repeatable (default: every enabled target)

- `--skip-tests`

  skip the SDK's tests after generation (the type-check still runs)

- `--offline`

  check each SDK only with check environments already in the cache, installing nothing (Python's uv venv and pinned pyright); a target whose environment is not cached fails

- `--integrate`

  build in a scratch directory and commit onto the 'generated' branch of the clone at each target's output_path (which must be a clone of its production_repo)

- `--push`

  with --integrate, push 'generated' to origin after each commit, fast-forward only

- `--resume`

  with --integrate, resume after the conflict review merges, and fail while it is still open (the next build resumes too)

- `--config-branch <name>`

  with --integrate, build config branch <name>: commit onto 'codegen/<name>' and integrate onto 'integrated/<name>', leaving 'generated' and the integrated branch alone

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.
<!-- generated:end -->

## Rules

- `--push`, `--resume` and `--config-branch` require `--integrate`.
- `--config-branch` builds locally and takes neither `--push` nor `--resume`.
- `--push` is fast-forward only.
- `--integrate` needs each `output_path` to be a clone of that target's `production_repo`.
- `--target` is repeatable. Without it, every enabled target is built. It works with or without `--integrate`.
- `--skip-tests` skips the SDK's tests. The type-check still runs.
- Python SDKs are checked with pyright, mypy and pytest (against the bundled mock server) in a uv environment in
  the stainlex cache directory, reused while `pyproject.toml` and the lock are unchanged. The first build installs it
  online. Go SDKs run `go build`, `go vet` and `go test`.
- When a check toolchain is missing (uv, Go), the SDK is still written with a `Toolchain/NotFound` Warning, and the
  summary says `not checked`. A failed online install is a `Toolchain/EnvironmentUnavailable` Warning, and is
  handled the same way.
- `--offline` installs nothing. A Python environment or pinned pyright that is not cached is a
  `Toolchain/EnvironmentUnavailable` Error, and that target is not written.
- `--target` must name a target in the config. Otherwise the command exits 2 and lists the targets it can build.

## Examples

**Build without the SDK tests**

```sh
$ stainlex build --skip-tests
```

```text
note Build/TestsSkipped [typescript]
  The SDK's tests were not run for the typescript target because of --skip-tests.
note Endpoint/NotConfigured openapi.yml:46:5 /paths/~1internal~1health/get
  get /internal/health is not bound to any method in the config, so no code is generated for it.
Wrote typescript to out/typescript (68 files); lint and tests passed.
2 diagnostic(s); the run succeeded.
```

**Push without integrating**

```sh
$ stainlex build --push
```

```text
error: --push, --resume and --config-branch need --integrate.
```

**Combine flags that exclude each other**

```sh
$ stainlex build --integrate --config-branch x --push
```

```text
error: --config-branch builds locally; it takes neither --push nor --resume.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every target was built and its checks passed. |
| 1 | A diagnostic at or above `--fail-on`, or a failed build, format, lint or test step. |
| 2 | Invalid usage, such as a flag that needs `--integrate`, or an unknown target. |
| 3 | Internal error. |
| 130, 143 | Interrupted. The first signal stops the pipeline cleanly. |

## JSON output

`--format json` prints the same document as [`lint`](lint.md), with `writtenTargets` and `failedTargets` filled in. Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex lint`](lint.md)
- [`stainlex preview`](preview.md)
- [`stainlex diff`](diff.md)
- [Environment](../environment.md)
