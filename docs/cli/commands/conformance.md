---
title: stainlex conformance
description: "Run the conformance scenarios against a target."
order: 1
group: Test
---

# stainlex conformance

Runs the conformance scenarios against the driver of one target. Without a filter it also audits that every contract row is covered. Use it to check that a generated SDK behaves as the contract says.

<!-- generated:start -->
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

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.
<!-- generated:end -->

## Rules

- `--target` is required.
- A target must have a driver: today `typescript`, `python` and `go`. The Python driver needs uv or Python, and the Go driver needs Go.
- The Python and Go drivers run from a stainlex source checkout, which holds the offline caches they build from. The npm package does not carry them, so `stainlex conformance --target python` and `--target go` exit `2` with a message that says so. The TypeScript driver runs from the package.
- `--scenario` is repeatable. A pattern matches `<row>/<id>` or `<id>`, and `*` matches any run of characters except `/`.
- A filtered run skips the row-coverage audit.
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
1 passed, 0 failed; rows covered 1/12
```

**Print the result as JSON**

```sh
$ stainlex conformance --target typescript --scenario 'timeouts/*' --isolated --format json
```

```text
{
  "schemaVersion": 6,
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
error: The nope target has no conformance driver. Targets with one: typescript, python, go.
```

**Run Python conformance from the npm package**

```sh
$ stainlex conformance --target python
```

```text
error: Python conformance runs from a stainlex source checkout, not from the installed package. See docs/cli/commands/conformance.md.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Every scenario passed. |
| 1 | A scenario failed, or an unfiltered run left a contract row uncovered. |
| 2 | Invalid usage, a target with no driver, a Python or Go run from the npm package, an invalid scenario, or no scenario matched. |
| 3 | Internal error. |

## JSON output

`--format json` prints `schemaVersion`, `target`, `runtime`, `results`, `uncoveredRows`, `exceptedRows` and `isFailing`. Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex build`](build.md)
- [`stainlex diff`](diff.md)
- [Environment](../environment.md)
- [Exit codes](../exit-codes.md)
