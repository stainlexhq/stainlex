---
title: stainlex workspace init
description: "Write .stainlex/workspace.json in the current directory; never overwrites."
order: 4
group: Migrate
---

# stainlex workspace init

<!-- generated:start -->
Writes `.stainlex/workspace.json` in the current directory. It never overwrites an existing file. Use it to pin the spec, the config and the output path of each target.

**Usage**

```sh
stainlex workspace init [flags]
```

**Flags**

- `--output-path <target=dir>`

  a target's output directory; repeatable

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `workspace_init` tool of [`stainlex mcp`](mcp.md), served with `--allow write`.
<!-- generated:end -->

## Rules

- `--output-path` takes `<target>=<dir>` and is repeatable. A target may be given once.
- An existing workspace file exits 2. Edit it, or delete it and run the command again.
- Uses the global `--spec` and `--config`. It does not use `--fail-on`.
- Without `--output-path`, the file has `"targets": []`.

## Examples

**Write the file with one output path**

```sh
$ stainlex workspace init --output-path typescript=sdks/ts
```

```text
Wrote .stainless/workspace.json.
Workspace file: .stainless/workspace.json
Config: stainless.yml
Specs: openapi.yml
Targets: typescript -> sdks/ts
Generator version: not pinned
```

**Run it again**

```sh
$ stainlex workspace init
```

```text
error: A workspace file already exists at .stainless/workspace.json, and workspace init never overwrites one. Edit it, or delete it and run workspace init again.
```

**Give a malformed output path**

```sh
$ stainlex workspace init --output-path bad
```

```text
error: option '--output-path <target=dir>' argument 'bad' is invalid. Expected <target>=<dir>, for example typescript=sdks/ts.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The file was written. |
| 2 | Invalid usage, or the file already exists. |
| 3 | Internal error. |

## JSON output

`--format json` prints the same document as [`workspace status`](workspace-status.md).

## See also

- [`stainlex workspace status`](workspace-status.md)
- [`stainlex workspace`](workspace.md)
- [`stainlex init`](init.md)
