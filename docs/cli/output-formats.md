---
title: Output formats
description: "The four --format values, which commands accept each, and the schemas of the JSON results."
order: 3
---

# Output formats

`--format` picks how a command prints its result. It is a [global flag](global-flags.md), so it goes before or after the command.

| Format | What it prints | Accepted by |
|---|---|---|
| `pretty` | Text for people. The default. | Every command. |
| `json` | One JSON document. | Every command, except `lint --watch` and `preview --watch`. |
| `jsonl` | One compact JSON document per line, one per run. | `lint --watch`, `preview --watch` and `monitor daemon` only. |
| `junit` | JUnit XML. | `monitor run` only. |

Any other value exits 2: `error: option '--format <format>' argument 'yaml' is invalid. Allowed choices are pretty, json, jsonl, junit.`

## Refusals

A check runs before the command starts, so a refused format does nothing else.

```sh
$ stainlex lint --format jsonl
```

```text
error: --format jsonl is for lint --watch, preview --watch and monitor daemon only.
```

```sh
$ stainlex lint --format junit
```

```text
error: --format junit is for monitor run only.
```

```sh
$ stainlex lint --watch --format json
```

```text
error: lint --watch cannot print --format json, one document for several runs; use --format jsonl.
```

All three exit 2. A watch run takes `--format jsonl` or `pretty`.

Some commands only tell `json` apart from the rest. `schema`, `monitor schema`, `monitor serve` and the text form of `workspace init` and `workspace status` print the same for every other format.

## Where output goes

Diagnostics go to stdout for `lint`, `build`, `diff`, `preview`, `migrate` and `adopt`. For `release status` and `spec --transformed`, stdout holds the report or the document, and diagnostics go to stderr. Usage errors go to stderr.

A message or a report that quotes a URL leaves out its user name and password, so a token in a git remote is never printed.

## Diagnostic detail

A diagnostic's message says what is wrong in your terms and what you can do. Some diagnostics also carry a `detail`: the stainlex feature and phase that own the gap, the internal reason and the evidence behind it. It is for reporting an issue, not for acting on.

- `pretty` prints it only with [`--debug`](global-flags.md), as a `detail:` line under the message:

  ```text
  error Unsupported/NotYetWritten openapi.yml:12:7 /paths/~1pets~1{petId}/get [python]
    The python target cannot write method pets.retrieve: parameter petId: positional yet, so python is not built.
    detail: Owner: F22 (M5). Reason: method pets.retrieve: parameter petId: positional.
  ```

- `json` and `jsonl` always write it, as the diagnostic's last key, `detail`. A diagnostic with none has no `detail` key.

## JSON schemas

`stainlex schema --result` prints one schema for the `--format json` result of these commands:

- `init`, `lint` and `build`;
- `explain`;
- `diff`;
- `preview`;
- `migrate`;
- `adopt`;
- `release status`;
- `conformance`;
- `workspace init` and `workspace status`.

Every document carries `schemaVersion`. Print the schema with:

```sh
$ stainlex schema --result
```

These results have their own shape:

- `monitor run` has its own schema: `stainlex monitor schema --report`.
- `spec --transformed` prints the spec itself, so it has no stainlex schema.

`stainlex schema` without a flag prints the schema of the config file.

## See also

- [Global flags](global-flags.md)
- [Exit codes](exit-codes.md)
- [`stainlex schema`](commands/schema.md)
