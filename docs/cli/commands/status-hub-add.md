---
title: stainlex status hub add
description: "Add status pages to the hub by their addresses."
order: 26
group: Status
---

# stainlex status hub add

<!-- generated:start -->
Add status pages to the hub by their addresses. Your admin looks all of them up first. If one cannot be added, none is, and the command says why. One that the hub has already is left out, so you can run the same command again.

**Usage**

```sh
stainlex status hub add <address...> [flags]
```

**Arguments**

- `address`: the address of a status page, such as status.example.com

**Flags**

- `--name <name>`

  what readers see (default: the page's own name); for one address

- `--group <group>`

  the word that they stand under, new or known

- `--link-only`

  list them as links without a state

- `--dry-run`

  look them up and show what would be added, and change nothing

- `--admin <url>`

  the admin, in place of adminUrl of status.yml; the API key is in STAINLEX_STATUS_TOKEN

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## Rules

- It works through your admin: `--admin`, or `adminUrl` of `status.yml`. The key is an API key with the scope `write`, in `STAINLEX_STATUS_TOKEN` and never in an argument. An owner makes one in the admin, under People and keys. Use an `https` address, because the key goes with every call; over `http` to another computer a warning on stderr says so.
- It works only through the admin. While that is down, wait: the page itself is not affected.
- **All are added, or none.** The admin looks every address up first. If one is no address, is your own page or admin, or gives no state, nothing is added, and the command names each with its reason.
- A page that gives no state can be a link: add it by itself with `--link-only`. Without `--name` it has its own name, or its host.
- A path after the host is dropped. An address that leads on to another one is saved under that one.
- An address that the status hub has already is left out. The pages are added one after the other, so if the command stops half way, run it again.
- The status hub holds 100 pages. A key may make 60 calls a minute, so add 50 addresses at a time at most.

## Examples

```sh
$ stainlex status hub add payouts-status.larkmoor.example --group "Move money"
Added. Readers see it on the page in about a minute.
  x2k9v4m7q1ab  Larkmoor Payouts: Operational
    https://payouts-status.larkmoor.example, in Move money
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The pages were added, were there already, or with `--dry-run` could be added. |
| 1 | The admin does not answer or refuses the call. |
| 2 | Invalid usage: an address cannot be added, or an option, `status.yml` or the address of the admin does not fit. Nothing was written. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, adminAddress, isRecorded, added, alreadyListed, publishingProblem}`. Each of `added` has the `address` that you typed, and the `id`, `name`, `url`, `group`, `is_read` and `status` of the page; with `--dry-run` `isRecorded` is `false` and each `id` is `null`. `publishingProblem` says why readers do not get the change, else it is `null`. When the command does not do it, the document is `{schemaVersion, error}`, and `error` has `code`, `message`, `exitCode` and `commandLines`, which is `null` here. There is no published schema.

## See also

- [`stainlex status hub list`](status-hub-list.md)
- [`stainlex status hub remove`](status-hub-remove.md)
- [List other status pages on yours](../guides/status-page-hub.md)
