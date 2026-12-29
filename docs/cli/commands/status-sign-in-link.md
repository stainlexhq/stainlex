---
title: stainlex status sign-in-link
description: "Print a link that signs one person in to the admin."
order: 10
group: Status
---

# stainlex status sign-in-link

<!-- generated:start -->
Print a link that signs one person in to the admin of your status page. It works once, for 15 minutes. Run it on the host for the first owner, and whenever your identity provider or your mail is down.

**Usage**

```sh
stainlex status sign-in-link [flags]
```

**Flags**

- `--email <address>`

  the email address of the person

  Required

- `--role <role>`

  what the person may do; the first person is always an owner, and somebody who is known keeps their role without it

  Choices: owner, editor, reader

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because whoever has the link it prints can sign in to the status page. Run it on the host.
<!-- generated:end -->

## Rules

- The first person becomes an owner. Until there is an owner, the admin shows only how to run this command.
- Once there is an owner, name what a new person may do with `--role`. The same goes for somebody an owner has disabled, who is let in again.
- Somebody who is known keeps their role. With `--role` the role changes. The last owner stays an owner.
- The link opens a page with a button. Only the button signs in, so a program that looks at the link does not use it up.
- Whoever has the link can sign in with it. Do not put it in a chat or a log.
- Making a link and using it are both in the change log of the status page.
- It needs the database, and `adminUrl` from `status.yml`, which the link begins with. Other faults in `status.yml` do not stop it. It uses no provider, no mail and no network.
- `--config` names `status.yml`. Without it, the command reads `status.yml` in the folder where you run it.
- It never makes a database, and it needs Node.js 24.15 or newer.

## Examples

Sign in for the first time, in the folder of your compose file:

```sh
$ docker compose exec status stainlex status sign-in-link --email ada@example.com
Open this address in a browser to sign in. Role: owner. It works once, for 15 minutes.
https://status-admin.example.net/sign-in/link/Zk3vT0c4mYw1RrJ8uQe6XbN5sHdL2aPf9GiKo7VtCxE
```

Let a new colleague write incidents while your identity provider is down:

```sh
$ docker compose exec status stainlex status sign-in-link --email grace@example.com --role editor
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The link was printed. |
| 1 | The database cannot be used, or Node.js is too old. |
| 2 | Invalid usage: the address, the role or `status.yml` does not fit. Nothing was written. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, address, role, expiresAt}`. `expiresAt` is in ISO 8601 and UTC. There is no published schema.

## See also

- [`stainlex status`](status.md)
- [`stainlex status schema`](status-schema.md)
