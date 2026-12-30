---
title: stainlex status draft
description: "List the drafts of incidents, and publish or dismiss them."
order: 11
group: Status
---

# stainlex status draft

<!-- generated:start -->
List the incidents that your checks prepared and nobody has published, and publish or dismiss them. Readers see nothing of a draft.

**Usage**

```sh
stainlex status draft <command>
```

**Subcommands**

- [`stainlex status draft list`](status-draft-list.md): List the drafts that wait for a decision.
- [`stainlex status draft publish`](status-draft-publish.md): Publish a draft as an incident.
- [`stainlex status draft dismiss`](status-draft-dismiss.md): Dismiss a draft, which readers never see.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- A draft is an incident that your monitor's checks prepared. Readers see nothing of it until somebody publishes it.
- The subcommands work only through your admin, with an API key in `STAINLEX_STATUS_TOKEN`.

## Examples

```sh
$ stainlex status draft list
$ stainlex status draft publish
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The help text was printed. |
| 2 | Invalid usage. |

Every other code comes from the subcommands.

## See also

- [`stainlex status draft list`](status-draft-list.md)
- [`stainlex status draft publish`](status-draft-publish.md)
- [`stainlex status draft dismiss`](status-draft-dismiss.md)
- [`stainlex status incident`](status-incident.md)
