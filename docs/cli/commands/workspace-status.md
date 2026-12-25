---
title: stainlex workspace status
description: "Print the workspace a run here would use."
order: 5
group: Migrate
---

# stainlex workspace status

<!-- generated:start -->
Prints the workspace a run in this directory would use: the workspace file, the config, the specs, the targets and the pinned generator version. Use it to check what stainlex picks up before you build.

**Usage**

```sh
stainlex workspace status [flags]
```

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `workspace_status` tool of [`stainlex mcp`](mcp.md), served by default.
<!-- generated:end -->

## Rules

- Takes no flags of its own. It uses the global `--spec` and `--config`, and does not use `--fail-on`.
- With no config found, it exits 2 with `No stainless config file …`.
- Only `--format json` changes the output. Every other format prints the text form.

## Examples

**Print the workspace as JSON**

```sh
$ stainlex workspace status --format json
```

```text
{
  "schemaVersion": 8,
  "workspaceFile": ".stainless/workspace.json",
  "config": "stainless.yml",
  "specs": [ "openapi.yml" ],
  "targets": [ { "target": "typescript", "outputPath": "out/typescript" } ],
  "generatorVersion": null,
  "diagnostics": []
}
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The workspace was printed. |
| 2 | Invalid usage, or no config found. |
| 3 | Internal error. |

## JSON output

`--format json` prints `schemaVersion`, `workspaceFile`, `config`, `specs`, `targets`, `generatorVersion` and `diagnostics`. Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex workspace init`](workspace-init.md)
- [`stainlex workspace`](workspace.md)
- [Output formats](../output-formats.md)
