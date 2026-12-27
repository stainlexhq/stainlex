---
title: stainlex spec
description: "Print the spec after openapi.transforms."
order: 4
group: Get started
---

# stainlex spec

<!-- generated:start -->
Prints the OpenAPI spec after the `openapi.transforms` of the config have run. The output is YAML by default and JSON under `--format json`. Use it to see the spec the generator really reads.

**Usage**

```sh
stainlex spec [flags]
```

**Flags**

- `--transformed`

  print the spec after the config's openapi.transforms have run

  Required

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `spec` tool of [`stainlex mcp`](mcp.md), served by default.
<!-- generated:end -->

## Rules

- `--transformed` is required. `stainlex spec` alone exits 2 with `required option '--transformed' not specified`.
- The document goes to stdout. Diagnostics go to stderr: lines under `--format pretty`, a JSON array under `--format json` (`[]` when there are none).
- The YAML has no anchors or aliases, no line folding and keeps the source key order.

## Examples

**Print the transformed spec as YAML**

```sh
$ stainlex spec --transformed
```

```text
openapi: 3.0.3
info:
  title: Acme API
  version: 1.0.0
paths:
  /accounts/{account_id}:
    get:
      operationId: getAccount
…
```

**Print it as JSON**

```sh
$ stainlex spec --transformed --format json
```

```text
{ "openapi": "3.0.3", "info": { "title": "Acme API", "version": "1.0.0" }, … }
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The document was printed. |
| 1 | The run failed at `--fail-on`, or produced no document. |
| 2 | Invalid usage, such as a missing `--transformed`. |
| 3 | Internal error. |

## JSON output

The document is the spec itself, so it has no stainlex schema. Under `--format json`, the diagnostics on stderr follow the [`lint`](lint.md) diagnostic shape.

## See also

- [`stainlex lint`](lint.md)
- [`stainlex schema`](schema.md)
- [Output formats](../output-formats.md)
