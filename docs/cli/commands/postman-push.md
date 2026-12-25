---
title: stainlex postman push
description: "Upload the collection postman generate wrote into your Postman collection, keeping your team's edits."
order: 4
group: Postman
---

# stainlex postman push

<!-- generated:start -->
Upload the collection file `stainlex postman generate` wrote into your Postman collection. Use it after each generate to publish the change. Push keeps what your team edited in Postman: the collection's description and scripts, each request's scripts and saved examples, and the requests stainlex did not generate. With `--create --workspace <id>` it creates the collection the first time.

**Usage**

```sh
stainlex postman push [flags]
```

**Flags**

- `--out <dir>`

  the directory holding the generated collection file (default: `postman/`)

- `--collection <uid>`

  the UID of the collection to update (default: POSTMAN_COLLECTION_UID)

- `--api-key-env <NAME>`

  the variable that holds the Postman API key (default: `POSTMAN_API_KEY`)

- `--api-url <url>`

  the Postman API's base URL (default: `https://api.postman.com`)

- `--prune`

  remove requests the generated collection no longer has (Postman's orphan requests)

- `--dry-run`

  read the collection and print the change, send nothing else

- `--create`

  create the collection when it does not exist, in --workspace

- `--workspace <id>`

  the workspace --create creates the collection in

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `postman_push` tool of [`stainlex mcp`](mcp.md), served with `--allow remote --toolsets postman`.
<!-- generated:end -->

## Rules

- Uploads the one `*.postman_collection.json` under `--out`. It never reads the spec, the config or the converter, so run `stainlex postman generate` first.
- Checks everything it can before sending a request: the collection UID, `--create` with `--workspace`, the API key, then the file against the Postman collection v2.1 schema.
- The collection UID is `--collection`, else `POSTMAN_COLLECTION_UID`.
- The API key is read from the variable `--api-key-env` names, `POSTMAN_API_KEY` by default. It is sent only in the `X-API-Key` header. It is never printed, logged or written.
- Reads the collection, merges the file into it, and replaces it with one `PUT`. When nothing changed it sends no `PUT` and prints "already up to date".
- Requests in Postman that stainlex did not generate are kept, each with a `Postman/RequestKept` warning. With `--prune` they are removed.
- With `--dry-run` it reads the collection, prints the change and sends nothing else.
- With `--create --workspace <id>`, a missing collection is created in that workspace. Push prints its UID: set `POSTMAN_COLLECTION_UID` to it for the next push.
- With `--format json` it prints one document with `added`, `changed`, `removed`, `kept`, `unchangedCount` and `created`. Its schema is part of `stainlex schema --result`. The `Postman/RequestKept` warnings go to stderr as a JSON array, so stdout stays one document.
- EU teams pass `--api-url https://api.eu.postman.com`. An agent cannot pass it over [`stainlex mcp`](mcp.md), which pushes only to the default address, so EU teams run the push themselves.

## Examples

Create the collection once, then push each release:

```sh
$ stainlex postman push --create --workspace 1f0e2d3c-0000-4000-8000-000000000000
Created 12345678-9abc-def0-1234-56789abcdef0 in workspace 1f0e2d3c-0000-4000-8000-000000000000 with 12 requests.
Set POSTMAN_COLLECTION_UID to 12345678-9abc-def0-1234-56789abcdef0 for the next push.
$ POSTMAN_COLLECTION_UID=12345678-9abc-def0-1234-56789abcdef0 stainlex postman push
added pets.create
Pushed to 12345678-9abc-def0-1234-56789abcdef0: 1 added, 0 changed, 0 removed, 0 kept, 12 unchanged.
```

## Exit codes

| Code | Meaning |
|---|---|
| `0` | The collection was pushed, created, already up to date, or the change was printed with `--dry-run`. |
| `1` | `Postman/CollectionFileInvalid`: the file is not JSON or fails the v2.1 schema. `Postman/CollectionNotFound`: no collection has the UID; import the file once in Postman, or rerun with `--create --workspace <id>`. `Postman/AccessDenied`, `Postman/RateLimited` or `Postman/RequestFailed`: the Postman API refused or failed. |
| `2` | Invalid usage: no collection UID, `--create` without `--workspace`, or several collection files under `--out` (`stainlex.postmanCollectionFile`). `Postman/ApiKeyMissing`: the key variable is unset. `Postman/CollectionFileMissing`: run `stainlex postman generate` first. |
| `3` | An internal error in stainlex. |

## See also

- [`stainlex postman`](postman.md)
- [`stainlex postman setup`](postman-setup.md)
- [Environment variables](../environment.md)
