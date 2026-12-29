---
title: Watch the API monitor itself with a heartbeat
description: "Make a service you choose alert when your stainlex monitor stops running, by pinging a URL after every run. A failing API check is not a missed ping, and no service is a default."
order: 11
group: Monitor guides
---

# Watch the API monitor itself with a heartbeat

A monitor that stops, because a schedule was deleted, a card expired or an account was suspended, sends nothing. Missed-run detection only fires when a run happens, so stainlex cannot report its own silence. A heartbeat closes that gap from the outside: after every run, stainlex sends one request to a URL you chose, and a service you chose alerts you when the requests stop.

The heartbeat has no default URL, and stainlex ships no heartbeat service. The URL is yours, set in `monitors/config.yml` as an environment reference, and every request goes there and nowhere else.

## Pair it with a service

1. At a heartbeat service of your choice, create a check that expects a ping. It can be a hosted service or one you run yourself, if it accepts a plain `GET`.
2. Set its **period** to how often the monitor runs: the cron of the schedule, or the daemon's pass interval. Set its **grace** to about two periods, so one slow run does not alert and a missing one does. Both are settings of that service, not of stainlex; the figures are guidance, not a stainlex default.
3. Give stainlex the service's ping URL as an environment variable, and name it in `config.yml`:

```yaml
heartbeat:
  url: "{{env.HEARTBEAT_URL}}"
  failUrl: "{{env.HEARTBEAT_FAIL_URL}}"   # optional
```

`url` is required and `failUrl` is optional. Each must be exactly one `{{env.NAME}}`: a literal URL is refused with `Monitor/LiteralSecret`, because a ping URL is a secret. stainlex sends the URL as you give it and adds nothing to it, so whatever the service's ping URL and its failure URL look like, paste each into its variable. `stainlex monitor schema --settings` prints the schema.

`monitor init` and `monitor bundle` list both names as secret slots in the files they write, with no value. See [Where it pings from](#where-it-pings-from).

## What stainlex sends

One `GET` with no body and no headers of its own, after the run's state, history and report are written. A `2xx` answer is a ping. The request times out after 10 seconds, and a network error or a `5xx` is tried once more; a `4xx` is final. The attempt is made once per finished run, so the heartbeat's period is the schedule's.

| When | What pings |
|---|---|
| `monitor run` | once, after the run finishes |
| `monitor daemon` | after each run, and on a pass with nothing due, so a quiet hour still pings |
| `monitor serve` | after each `POST /run` |
| AWS Lambda, Cloudflare Workers, Cloud Run | after each scheduled run |

A run that is interrupted before it commits pings nothing, which is what a heartbeat is for.

## `url` or `failUrl`

The ping goes to `url` when the monitor is working, and to `failUrl` when the monitor itself is **impaired**. A monitor is impaired when:

- an alert delivery failed (a channel did not accept a message);
- a run raised a `Monitor/*` Error, such as an unreadable state, `Monitor/StateUnwritable` or `Monitor/AlertDeliveryFailed`;
- the run history could not be written (`Monitor/HistoryUnwritable`).

`Monitor/UpgradeStepNeeded`, which says that something new needs a step from you after an update, is a Note and **not** an impairment.

A failing API check is **not** an impairment. It is a result, and your alert channels are what report it, so a monitor that is catching failures keeps pinging `url`. Without `failUrl`, an impaired run pings nothing, and the missing ping is the alarm. With `failUrl`, point it at the service's failure endpoint if it has one, so the service alerts at once instead of after the grace period.

## When the ping fails

The heartbeat fails open. A ping that fails (a network error, a `4xx` or `5xx` after the retry, or an unset variable) raises `Monitor/HeartbeatFailed`, a Warning, and writes one line to stderr whatever `--format` is:

```text
warning: heartbeat failed: url {{env.HEARTBEAT_URL}}, reason: the heartbeat URL answered HTTP 404
```

The run's exit code and result do not change, because the service alerts on the missing ping anyway. The line and the report name the `{{env.NAME}}` reference, never the URL, and a reason never holds the URL or any other secret. The run report has a `heartbeat` field, `{ "status": "pinged" | "failed" | "notConfigured", "url": "{{env.NAME}}", "reason": ... }`. It is `notConfigured` when the monitor was impaired and `failUrl` is not set, and the field is absent when `config.yml` sets no heartbeat.

## Where it pings from

The heartbeat shows that the runner that pings is alive, so give each runner its own service check, and ping from the same place the checks run. Two runners on different providers each keep their own heartbeat; neither reports that the other died. See [Watch the watcher](../../agents/monitor-off-production-cloud.md#8-watch-the-watcher) for running two runners.

On AWS Lambda, Cloudflare Workers and Cloud Run the variables are set like any other secret of the deploy; `monitor init` lists the names `HEARTBEAT_URL` and `HEARTBEAT_FAIL_URL` among the secret slots of the deploy files it writes, with no value. Cloudflare Workers pings with `fetch` from the run, with no refusal.

## See also

- [Send API monitor alerts](monitor-alert-channels.md)
- [`monitor run`](../commands/monitor-run.md) and [`monitor daemon`](../commands/monitor-daemon.md)
- [Run your monitor off your production cloud](../../agents/monitor-off-production-cloud.md)
