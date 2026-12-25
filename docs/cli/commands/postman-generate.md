---
title: stainlex postman generate
description: "Write the Postman collection and its environment files from your SDK and spec, offline."
order: 3
group: Postman
---

# stainlex postman generate

<!-- generated:start -->
Write a Postman collection shaped like your SDK: one folder per resource, each request named by its method path, such as `cards.transactions.list`. Beside it, write one environment file per SDK environment. Use it to give your API's users a collection that matches the SDK. Run `stainlex postman setup` once first.

**Usage**

```sh
stainlex postman generate [flags]
```

**Flags**

- `--out <dir>`

  the directory the collection and environments are written to (default: `postman/`)

- `--dry-run`

  list the files that would be written and write none

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `postman_generate` tool of [`stainlex mcp`](mcp.md), served with `--allow write --toolsets postman`.
<!-- generated:end -->

## Rules

- Builds the SDK model as `lint` does, then converts the spec after `openapi.transforms` with the pinned converter. It never opens a socket.
- Writes `<slug>.postman_collection.json` and `<slug>.<environment>.postman_environment.json` under `--out`, where `<slug>` is the collection's name in lower case. It overwrites those files and leaves every other file in the directory alone.
- Two runs on the same inputs write the same bytes.
- Writes no credential. Each auth variable is written empty, as a secret, for you to fill in Postman.
- Prints the files, the number of requests and folders, and how many spec endpoints the SDK does not configure. Those endpoints are counted, not written.
- With `--dry-run` it lists the files and writes none.
- With `--format json` it prints one document with `files`, `requestCount`, `folderCount` and `endpointsNotInSdk`. Its schema is part of `stainlex schema --result`.

## Examples

Write the collection into `postman/`:

```sh
$ stainlex postman generate
Wrote postman/monitor-cards-api.postman_collection.json
Wrote postman/monitor-cards-api.production.postman_environment.json
4 requests in 3 folders; 2 endpoints not in the SDK.
```

List the files without writing them:

```sh
$ stainlex postman generate --dry-run
Would write postman/monitor-cards-api.postman_collection.json
Would write postman/monitor-cards-api.production.postman_environment.json
4 requests in 3 folders; 2 endpoints not in the SDK.
```

## Exit codes

| Code | Meaning |
|---|---|
| `0` | The files were written, or listed with `--dry-run`. |
| `1` | The run stops before the SDK model (for example, the config does not validate or the spec does not load), or `Postman/ConversionFailed`: the converter refused the spec. |
| `2` | Invalid usage, `Postman/ConverterMissing` (run `stainlex postman setup` once), or `Postman/EnvironmentNamesCollide`: two environments produce the same file name. |
| `3` | An internal error in stainlex. |

## See also

- [`stainlex postman`](postman.md)
- [`stainlex postman setup`](postman-setup.md)
- [`stainlex lint`](lint.md)
