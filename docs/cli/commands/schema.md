---
title: stainlex schema
description: "Print the bundled config JSON schema."
order: 3
group: Get started
---

# stainlex schema

<!-- generated:start -->
Prints the bundled JSON schema of the config file. With `--result` it prints the schema of the documents that `--format json` produces. Use it to validate a config in an editor or a script.

**Usage**

```sh
stainlex schema [flags]
```

**Flags**

- `--result`

  print the --format json result schema instead

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `schema` tool of [`stainlex mcp`](mcp.md), served by default.
<!-- generated:end -->

## Rules

- `--format` is ignored: the output is always indented JSON on stdout.

## Examples

**Save the config schema**

```sh
$ stainlex schema > config-schema.json
```

**Print the result schema**

```sh
$ stainlex schema --result
```

```text
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "stainlex --format json results",
  "anyOf": [ … ]
}
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The schema was printed. |

## JSON output

The output is itself a JSON schema. `--result` prints the one schema that covers the `--format json` result of the commands that have one.

## See also

- [`stainlex lint`](lint.md)
- [`stainlex spec`](spec.md)
- [Output formats](../output-formats.md)
