---
title: stainlex status serve
description: "Run the admin and publish the page, until stopped."
order: 4
group: Status
---

# stainlex status serve

<!-- generated:start -->
Run the admin of your status page, and publish the page to its store: at once after a change, and once a minute. `docker compose up` runs this command for you. It runs until SIGINT or SIGTERM, and finishes what it is publishing before it stops.

**Usage**

```sh
stainlex status serve [flags]
```

**Flags**

- `--admin-port <n>`

  the port of the admin (default: `8080`)

- `--subscriber-port <n>`

  the port where readers sign up for status updates, change them and leave; it is open only with subscriberUrl in status.yml (default: `8081`)

- `--state <file>`

  the database of the status page, which is made when it is not there (default: `/state/status.sqlite`)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it runs until it is stopped.
<!-- generated:end -->

## Rules

- It needs `publicUrl`, `adminUrl` and `publishTo` in `status.yml`. `--config` names the file. Without it, the command reads `status.yml` in the folder where you run it. A folder in `publishTo` is relative to the file.
- Any other setting that is wrong, or whose secret is not set, switches off its own part only. The command prints which part and why when it starts.
- It makes the database when there is none, in a folder that must exist, on a local disk. It needs Node.js 24.15 or newer.
- Until something was published, it tests at every start that the store keeps the conditions of a write, and refuses a store that does not.
- It publishes when it starts, within a second of a change in the database, and once a minute. When publishing fails, readers keep the last page, and the next minute tries again. The log says why, and so do your `teamAlerts`: once when it stops, and once when it is back.
- Once a minute it starts and ends planned downtime whose time has come, unless you switched that off for it. After a stop, it records the steps it missed with their planned times, and tells your `teamAlerts`. Downtime whose checks still fail at its planned end stays in progress, and your team is asked.
- With `monitorHistory`, it reads the monitor's feed once a minute. When a check that watches a component keeps failing, it prepares a draft and tells your `teamAlerts` which check fails, with a link to the draft. It tells them again after 10, 30 and 60 minutes. Readers see nothing until somebody presses "Publish". When the checks pass for five minutes first, it withdraws the draft and says so.
- During planned downtime, failing checks prepare no draft. A failure that is still there five minutes after the planned end does.
- It reminds your `teamAlerts` three hours before downtime starts, and of an incident that is still open after 3, 6, 12 and 24 hours, then daily.
- With `backupTo`, it copies the database to that private store: every hour in which something changed, and once a day in any case. [`status backup`](status-backup.md) has the rules, and says who may read a backup.
- When a newer stainlex has to change the database, it first keeps a copy beside it, such as `status.sqlite.schema-1`. Without room for the copy it changes nothing and does not start. Delete the copy once you no longer want to go back: it holds everything the database holds.
- When such a change fails, nothing of it stays. The server stops with `Status/SchemaStepFailed`, readers keep the page as it was, and the message names the version to go back to, which runs on the database as it is.
- To go back later, stop the server, and with the older version run [`status restore`](status-restore.md) on that copy. What became public since then is taken back from the page; drafts and changes to people and keys are lost.
- It deletes old rows, at most 500 of a kind a minute: sessions and sign-in links that are over, the hashed addresses of the request limits after 24 hours, and lines of the change log after 400 days. A line stays while its incident is open or its change is not public yet. Incidents, their updates and uptime are never deleted. To keep the whole log, run [`status export`](status-export.md) now and then.
- `GET /healthz` answers 200 when the work of a minute was finished in the last three minutes, and 503 otherwise. A store that is down does not make it unhealthy. Its header `Status-Forwarded-Count` says how many addresses the proxies in front passed on, for `status doctor`.
- With `heartbeatUrl`, it calls that address after each minute in which nothing failed. Use a service that tells you when the calls stop.
- It listens on every address of the machine with plain HTTP. Put a proxy with HTTPS in front, as `compose.yml` does, because browsers keep a session only over HTTPS, or on `localhost`. Set `trustedProxies` to the number of your proxies. With more than one, [each must pass on the addresses](../guides/status-page-hosting.md#behind-a-cdn-or-another-proxy) of those before it.
- Two servers on one database by mistake do no harm: each job runs on one of them at a time.
- On SIGINT or SIGTERM it takes no more requests, finishes the requests and the publishing under way, and stops. A second signal stops it at once. The next start repairs whatever was left half done.

## Examples

Start it by hand on a laptop, beside a `status.yml` that `stainlex status init --store ./page` wrote:

```sh
$ stainlex status serve --state ./status.sqlite --admin-port 8480
The admin listens on port 8480. Open it at http://localhost:8480
```

Then print the link for the first owner, in another terminal:

```sh
$ stainlex status sign-in-link --email ada@example.com --state ./status.sqlite
```

## Exit codes

| Code | Meaning |
|---|---|
| 1 | The database or the store cannot be used, or Node.js is too old. |
| 2 | Invalid usage: a wrong port, no `status.yml`, or one without the three settings it needs. |
| 3 | An internal fault in stainlex, or the port could not be opened. |
| 130, 143 | Stopped by SIGINT or SIGTERM. |

## JSON output

`--format json` prints `{schemaVersion, adminUrl, adminPort}` once, when the admin answers. Failures go to stderr, one line each, in either format. There is no published schema.

## See also

- [`stainlex status`](status.md)
- [`stainlex status backup`](status-backup.md)
- [`stainlex status init`](status-init.md)
- [`stainlex status sign-in-link`](status-sign-in-link.md)
