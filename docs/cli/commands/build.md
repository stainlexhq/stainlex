---
title: stainlex build
description: "Build every enabled target and run its checks."
order: 1
group: Build and release
---

# stainlex build

<!-- generated:start -->
Runs the full pipeline for every enabled target: emit, format, lint and test. Each SDK is written to its output path. Use it to generate the SDKs after you change the spec or the config. With `--integrate`, each SDK is committed onto the `generated` branch of the clone at its `output_path` instead.

**Usage**

```sh
stainlex build [flags]
```

**Flags**

- `--target <target>`

  build only this enabled target, and with --integrate integrate only it; repeatable (default: every enabled target)

- `--skip-tests`

  skip the SDK's tests after generation (the type-check still runs)

- `--skip-unsupported`

  leave out each method or model a target cannot write yet, with an Unsupported/Skipped warning each, instead of not building the target

- `--offline`

  use no network: check each SDK only with what is already in the cache, installing nothing (Python's uv venv and pinned pyright, Go's modules and toolchain); a target whose environment is not cached fails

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

**Agent access:** the `build` tool of [`stainlex mcp`](mcp.md), served with `--allow write`. Below `--allow remote` it always runs with `--offline`.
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
- An SDK with an [MCP server](../../targets/mcp-server.md) (`mcp_server`) has that package checked too: the server is
  compiled, then started and asked for its tools. The packages it needs are installed with npm into the stainlex cache
  directory, once and online. `--skip-tests` leaves out the start. What the check finds is an Error, and the SDK is still
  written. A build of other targets runs none of it. The package of a Cloudflare Worker (`generate_cloudflare_worker`) is
  not checked.
- The [docs site](../../guides/docs-site/index.md) of `targets.docs` is checked too: its packages are installed in its folder,
  then the site is built and its pages and HTTP samples are checked. The first install needs the network and about 200 MB,
  and writes a lockfile when there is none.
  - `--skip-tests` leaves out the install and the build. The summary then says that the site was not built.
  - `--target` with your other targets leaves the site out.
- When a check toolchain is missing (uv, Go), the SDK is still written with a `Toolchain/NotFound` Warning, and the
  summary says `not checked`. A failed online install is a `Toolchain/EnvironmentUnavailable` Warning, and is
  handled the same way.
- `--offline` uses no network and installs nothing. A Python environment, pinned pyright, Go module or Go toolchain
  that is not cached is a `Toolchain/EnvironmentUnavailable` Error, and that target is not written.
  When only the packages of the MCP server's check are not cached, that is a Warning: the SDK is checked and written, and
  the server is written unchecked.
- `--skip-unsupported` leaves out each method or model a target cannot write yet, as `skip: [<target>]` in the config would, instead of not building that target. It is off by default.
  - Each member left out raises one `Unsupported/Skipped` warning.
  - A method that uses a skipped model, and a model that uses one, is left out too.
  - A pagination scheme the target cannot write is dropped with every method that uses it.
  - A shape of the client or the package as a whole still blocks the target.
  - To make a skip permanent, run `stainlex lint --fix`. It adds `skip: [<target>]` to each refused method, and to each refused model the config declares that no other method or model uses. A model in use gets no patch, because skipping it alone would leave its users naming a missing type.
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
Wrote typescript to out/typescript (68 files); lint passed, tests not run.
2 diagnostic(s); the run succeeded.
```

**Build what each target can write**

```sh
$ stainlex build --skip-unsupported
```

```text
warning Unsupported/Skipped [python] openapi.yml:181:5 /paths/~1pet~1{petId}/get
  Skipped `pets.retrieve` in the python SDK: non-string positional path parameters are not supported yet. To keep this out of the SDK on purpose, add `skip: [python]` to the method (`stainlex lint --fix` does it).
Wrote python to out/python (61 files); no lint or test command was run for this target.
python: written without 1 method (see the Warnings).
1 diagnostic(s); the run succeeded.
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
| 0 | Every target was built and its checks passed. Under `--skip-unsupported`, also when members were left out. |
| 1 | A diagnostic at or above `--fail-on`, or a failed build, format, lint or test step. A target blocked by a shape it cannot write yet. Under `--skip-unsupported --fail-on warning`, any member left out. |
| 2 | Invalid usage, such as a flag that needs `--integrate`, or an unknown target. |
| 3 | Internal error. |
| 130, 143 | Interrupted. The first signal stops the pipeline cleanly. |

## JSON output

`--format json` prints the same document as [`lint`](lint.md), with `writtenTargets` and `failedTargets` filled in, and `skipped` listing each member `--skip-unsupported` left out (`{ "target": "python", "member": "pets.retrieve", "kind": "method" }`). Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex lint`](lint.md)
- [`stainlex preview`](preview.md)
- [`stainlex diff`](diff.md)
- [Environment](../environment.md)
