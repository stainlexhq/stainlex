---
title: stainlex explain
description: "Explain a diagnostic code or a config key."
order: 5
group: Get started
---

# stainlex explain

<!-- generated:start -->
Explains one diagnostic code or one config key. For a code it prints the severities, the feature that raises it and what it means. For a key it prints whether stainlex honours it, what it is read as, and its part of the config schema. Use it when a diagnostic names a code you do not know, or before you add a key to the config.

**Usage**

```sh
stainlex explain <subject> [flags]
```

**Arguments**

- `subject`: a diagnostic code, which has a slash (Config/UndocumentedKey), or a config key path (targets.typescript.package_name, resources.*.methods)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `explain` tool of [`stainlex mcp`](mcp.md), served by default.
<!-- generated:end -->

## Rules

- A subject with a slash is a diagnostic code. Anything else is a config key path.
- In a key path, `*` stands for any name in a map and `[]` for any item of a list: `resources.*.methods`.
- It reads no file and no network, so it works outside a project.

## Examples

**Explain a diagnostic code**

```sh
$ stainlex explain Config/UndocumentedKey
```

```text
Config/UndocumentedKey
Severities: warning, error
Owner: F2

A config key or `x-stainless-*` extension appears in no documented Stainless source
```

**Explain a config key**

```sh
$ stainlex explain targets.typescript.package_name
```

```text
targets.typescript.package_name
Status: honoured
Owner: F21

The npm package name and import.

Schema:
{
  "type": "string",
  "description": "The npm package name and import."
}
```

**A misspelt subject**

```sh
$ stainlex explain client_setings
```

```text
error: client_setings is neither a diagnostic code nor a config key. Nearest diagnostic code: none is close. Nearest config key: client_settings.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The subject was explained. |
| 2 | Invalid usage, or no code and no key has that name. |
| 3 | Internal error. |

## JSON output

`--format json` prints one document with `schemaVersion`, `subject`, `kind` (`diagnosticCode` or `configKey`), `diagnostic` and `configKey`. The one that does not apply is `null`. Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex lint`](lint.md)
- [`stainlex schema`](schema.md)
- [Output formats](../output-formats.md)
