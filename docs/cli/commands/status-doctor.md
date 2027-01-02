---
title: stainlex status doctor
description: "Say what is wrong with your page, and what to do."
order: 28
group: Status
---

# stainlex status doctor

<!-- generated:start -->
Check everything your status page needs: the settings, the database, the admin, the stores, the public address, the monitor and the providers. Of each it says what is wrong and what to do next. Run it on the server, also when the admin is down.

**Usage**

```sh
stainlex status doctor [flags]
```

**Flags**

- `--admin-port <n>`

  the port that status serve listens on (default: `8080`)

- `--state <file>`

  the database of the status page (default: `/state/status.sqlite`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because the status commands have no toolset yet.
<!-- generated:end -->

## What it checks

| Check | What it finds |
|---|---|
| The settings in `status.yml` | A setting that is wrong, and a variable that is not set. It says which part is off because of it. |
| The database | A file that is missing, damaged, locked, or written by a newer stainlex. |
| The disk of the database | Less than 512 MB free, or a network disk, on which the database can be damaged. |
| What the server does by itself | Publishing that fails, and any other part that has stopped, with the time. |
| The clock of this machine | A clock more than a minute from that of the server of your page. Not with a folder as the store. |
| The admin and its sign-in page | A server that does not run or has stopped working, an address that does not lead to it, and an admin without an owner. |
| The proxies in front of the admin | A proxy that `trustedProxies` does not count, so that everybody shares one limit for signing in, and a proxy that [drops the addresses](../guides/status-page-hosting.md#behind-a-cdn-or-another-proxy) of a CDN in front of it. |
| The public store | A wrong name or key, half a key, a `gs://` store, and a store that ignores the conditions of a write. |
| The store of the backups | No `backupTo`, or a store that cannot be written to and read from with its own key. |
| The last backup | A last backup that is over a day old, with its time, or none at all. |
| The last drill | More than 90 days without a rehearsal of writing without the admin, or none at all. It gives you the command. |
| Changes made without the admin | Changes that did not fit and wait for a decision, with the reason of each. |
| The listed status pages | A status page on your list whose last read gave no state, and why. |
| The public address | See below. |
| The monitor's news, one check for each store | A monitor that has gone quiet, a clock that is ahead, and news that cannot be read. |
| The monitor's news without a key | News that anybody can read. It names your checks and hosts. |
| The providers of the page and the admin | A page or an admin with the DNS provider or in the network of a host that your monitor calls. |
| The login to the mail server | A mail server that cannot be reached or refuses the login of `email.smtpUrl`. |
| The records of the mail domain | A missing SPF or DMARC record, or two SPF records. Only with `subscriberUrl`, as the next two. |
| The daily limit of the mail provider | More subscribers than `email.perDay`, so that one update would not reach everybody, or no `perDay`. |
| The test email | No [test email](../guides/status-page-hosting.md#switch-the-emails-on) has passed, so nobody is sent anything. |

It opens the public address as a browser on another site does, and says which piece is missing:

- the front page at `/`, for which a CDN or Cloudflare R2 needs a setting of its own;
- the type and the cache time that stainlex stored with each file, and links without an ending, such as `/history`;
- the header that lets your own site read `live.json`;
- the status 404 for a page that is not there;
- an old copy that a CDN has kept for too long;
- Always Online, when Cloudflare answers. This setting cannot be seen from outside, so the note comes each time.

## Rules

- Run it where the server runs, so that it has the same `status.yml`, database and variables. With `compose.yml` that is `docker compose exec status stainlex status doctor`, or `docker compose run --rm status doctor` while the server is down.
- It works when the server is down, and says so. When the admin's address does not answer, it asks the server itself at `127.0.0.1`, on the port of `--admin-port`. So it can tell a server that is down from an address that leads nowhere. Use `docker compose exec` for this: another container cannot ask the server itself.
- Every finding has one next step. When there are several, begin at the top.
- All checks run at once, each for 18 seconds at most. One that fails or hangs is a finding, and the others go on.
- It writes a small test file to the public store and to the store of the backups, and deletes it again. It changes nothing else.
- It calls only your page, your admin, your stores, the DNS and your mail server, where it signs in and sends nothing. It does not try Slack or sign-in providers.
- It prints no key, no secret and no signed address. It does print the names of your stores and hosts.
- The providers are compared by their name servers and the networks of their addresses. It cannot see that two networks belong to one cloud.
- Before the first publish, the public address is tried with the test file, and the front page is not.

An owner's API key gets the same from a running server, with `GET /v1/pages/<page id>/doctor`.

## Examples

A server that has stopped:

```sh
$ docker compose run --rm status doctor
ok       The settings in status.yml
ok       The database
...
error    The admin and its sign-in page
         The server does not run, or cannot be reached: the admin does not answer (HTTP 502). It last looked after the page at 2026-12-29 03:12 UTC. The page stays up, but nobody can change it in the admin. (Status/AdminUnreachable)
         Next: Start the server with `docker compose up -d`. If it runs, look at `docker compose logs status`.
...
16 checks: 1 error.
```

List only the errors in a script:

```sh
$ stainlex status doctor --format json | jq -r '.checks[] | .name as $name | .findings[] | select(.severity == "error") | "\($name): \(.nextStep)"'
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | No error. There may be warnings and notes. |
| 1 | At least one error. |
| 2 | Invalid usage, or there is no `status.yml` that can be read. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{schemaVersion, checks, isFailing}`. Each check is `{name, findings}`, and `findings` is empty when all is well. A finding is `{code, severity, problem, nextStep}`. `severity` is `error`, `warning` or `note`. `code` is a `Status/*` code, or `null` where there is none, as for a part of the server that has stopped. `Status/CheckNotMade` means that a check could not be made, so it says neither that all is well nor that something is wrong. There is no published schema.

## See also

- [`stainlex status`](status.md)
- [`stainlex status init`](status-init.md)
- [`stainlex status publish`](status-publish.md), for the drill
- [`stainlex status serve`](status-serve.md)
