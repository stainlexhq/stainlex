---
title: stainlex status hub remove
description: "Remove a status page from the hub."
order: 27
group: Status
---

# stainlex status hub remove

<!-- generated:start -->
Remove a status page from the hub. The page itself is not touched.

**Usage**

```sh
stainlex status hub remove <id> [flags]
```

**Arguments**

- `id`: its id, from `status hub list`

**Flags**

- `--admin <url>`

  the admin, in place of adminUrl of status.yml; the API key is in STAINLEX_STATUS_TOKEN

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- It works through your admin: `--admin`, or `adminUrl` of `status.yml`. The key is an API key with the scope `write`, in `STAINLEX_STATUS_TOKEN` and never in an argument. An owner makes one in the admin, under People and keys. Use an `https` address, because the key goes with every call; over `http` to another computer a warning on stderr says so.
- It works only through the admin. While that is down, wait: the page itself is not affected.
- It asks nothing before it removes the page. You can add the page again, but it then has a new id and no logo.

## Examples

```sh
$ stainlex status hub remove r5n1y8p2f7gh
Removed: Tidewater Cloud. It leaves the page in about a minute.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The page was removed. |
| 1 | The admin does not answer or refuses the call. |
| 2 | Invalid usage: the status hub has no page with this id, or an option, `status.yml` or the address of the admin does not fit. Nothing was written. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, adminAddress, removed, publishingProblem}`. `removed` is the page as it was, and `publishingProblem` says why readers do not get the change, else it is `null`. When the command does not do it, the document is `{schemaVersion, error}`, and `error` has `code`, `message`, `exitCode` and `commandLines`, which is `null` here. There is no published schema.

## See also

- [`stainlex status hub list`](status-hub-list.md)
- [`stainlex status hub add`](status-hub-add.md)
- [List other status pages on yours](../guides/status-page-hub.md)
