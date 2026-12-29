---
title: stainlex status
description: "Run a status page on your own host."
order: 1
group: Status
---

# stainlex status

<!-- generated:start -->
Run a status page on your own host. The page is plain files in a store that readers open directly, so it stays up when your product is down.

**Usage**

```sh
stainlex status <command>
```

**Subcommands**

- [`stainlex status schema`](status-schema.md): Print the JSON schema of status.yml.
- [`stainlex status sign-in-link`](status-sign-in-link.md): Print a link that signs one person in to the admin.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- The settings of your host are in one file, `status.yml`. [`status schema`](status-schema.md) prints its schema.
- Only `status schema` and `status sign-in-link` exist so far.

## Examples

Save the schema for your editor:

```sh
$ stainlex status schema > status.schema.json
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Success. |
| 2 | Invalid usage. |

## See also

- [`stainlex status schema`](status-schema.md)
- [`stainlex status sign-in-link`](status-sign-in-link.md)
