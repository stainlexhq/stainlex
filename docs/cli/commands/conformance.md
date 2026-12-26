---
title: stainlex conformance
description: "Run the conformance scenarios against a target."
order: 1
group: Test
---

# stainlex conformance

<!-- generated:start -->
Runs the conformance scenarios against the driver of one target. Without a filter it also audits that every contract row is covered. Use it to check that a generated SDK behaves as the contract says.

**Usage**

```sh
stainlex conformance [flags]
```

**Flags**

- `--target <target>`

  the target whose conformance driver runs (required)

  Required

- `--scenario <pattern>`

  run only the scenarios matching <row>/<id> or <id>; * matches any run of characters except /; repeatable (default: every scenario, with the row audit)

- `--runtime <executable>`

  path to the JS runtime executable file that runs the drivers, not a command name (default: stainlex's own Node)

- `--isolated`

  build the fixtures in a fresh directory removed after the run, so runs in one checkout never share them

- `--build-variant <name>`

  run only the driver's build variant <name>, such as v2 for go (default: every build variant)

- `--offline`

  outside a stainlex source checkout, use only the Python environment or Go modules already in the cache, installing nothing; a cold cache exits 2

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `conformance` tool of [`stainlex mcp`](mcp.md), served with `--allow write --toolsets test`. Below `--allow remote` it always runs with `--offline`.
<!-- generated:end -->

## Rules

- `--target` is required.
- A target must have a driver: today `typescript`, `python`, `go`, `cli` and `mcp`. The Python driver needs uv or Python, the Go and CLI drivers need Go, and the MCP driver needs pnpm and Deno.
- In a stainlex source checkout with the seeded caches under `.cache/`, the Python and Go drivers build offline from them. A checkout without the caches a driver needs builds the way the package does.
- From the npm package, they build online on first use:
  - Python: a uv venv on the newest stable CPython 3.14 (an installed one, or one uv downloads; never a pre-release). The SDK's dependencies are installed at the versions its `requirements-dev.lock` pins. The venv is cached in the stainlex cache directory and reused, and each fixture gets its own venv over it, with its SDK linked in.
  - Go: the driver compiles with your own `GOPROXY`, `GOSUMDB` and module cache. Only `-mod=mod` (added to your own `GOFLAGS`) and `GOWORK=off` are added, so checksums are still verified.
- `mcp` runs the generated MCP server over stdio and over HTTP. It runs only the scenarios of the `mcp` row, so the other rows print `EXCEPTED`. Run it from a stainlex source checkout: there the server's packages are pinned by a lockfile. The npm package has no such lockfile, so pnpm picks the versions of indirect packages, and that is not tested.
- `--offline` uses only what is already cached, and installs nothing. A cold cache exits `2` with a message that says so. In a checkout it changes nothing.
- `--scenario` is repeatable. A pattern matches `<row>/<id>` or `<id>`, and `*` matches any run of characters except `/`.
- A filtered run skips the row-coverage audit.
- An unfiltered run in which no scenario passes fails: every row then prints `UNCOVERED`, also the rows a target is excused from.
- `--runtime` takes the path of a JS runtime executable, not a command name. The default is stainlex's own Node.
- `--isolated` builds the fixtures in a fresh directory and removes it after the run.
- `--build-variant` picks one build variant, such as `v2` for Go. The default is every variant.
- Drivers run in an isolated environment. See [Environment](../environment.md).

## Examples

**Run one row of scenarios**

```sh
$ stainlex conformance --target typescript --scenario 'timeouts/*' --isolated
```

```text
PASS timeouts/f12-acceptance-6
1 passed, 0 failed; rows covered 1/13
```

**Print the result as JSON**

```sh
$ stainlex conformance --target typescript --scenario 'timeouts/*' --isolated --format json
```

```text
{
  "schemaVersion": 8,
  "target": "typescript",
  "runtime": null,
  "results": [ { "id": "f12-acceptance-6", "fixture": "client-core-static", "row": "timeouts", "outcome": "pass", "failures": [] } ],
  "uncoveredRows": [],
  "exceptedRows": [],
  "isFailing": false
}
```

**Name a target with no driver**

```sh
$ stainlex conformance --target nope
```

```text
error: The nope target has no conformance driver. Targets with one: typescript, python, go, cli, mcp.
```

**Run Python conformance offline before its environment is cached**

```sh
$ stainlex conformance --target python --offline
```

```text
error: python conformance needs its environment in the cache, and --offline installs nothing; run it once without --offline. See docs/cli/commands/conformance.md.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every scenario passed. |
| 1 | A scenario failed, or an unfiltered run left a contract row uncovered. |
| 2 | Invalid usage, a target with no driver, a cold cache under `--offline`, an invalid scenario, or no scenario matched. |
| 3 | Internal error. |

## JSON output

`--format json` prints `schemaVersion`, `target`, `runtime`, `results`, `uncoveredRows`, `exceptedRows` and `isFailing`. Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex build`](build.md)
- [`stainlex diff`](diff.md)
- [Environment](../environment.md)
- [Exit codes](../exit-codes.md)
