---
title: Send API monitor alerts to Slack, email, PagerDuty and webhooks
description: "Route stainlex monitor alerts to Slack, email, PagerDuty or a signed webhook from one config.yml, see every failed delivery, and know what each exit code means."
order: 9
group: Monitor guides
---

# Send API monitor alerts to Slack, email, PagerDuty and webhooks

A check can alert through four kinds of channel: Slack, email (SMTP), PagerDuty and a signed webhook. You define the channels once in `monitors/config.yml`, then a check names the ones it wants. Every message sent, and every message that could not be sent, is recorded, so a bad secret or a provider outage never fails silently.

Every request goes to a URL, SMTP relay or routing key that you configured. stainlex has no default destination for any channel, and a secret never appears in a file: each one is written as `{{env.NAME}}` and read from the environment when the message is sent.

## Define channels

`monitors/config.yml` sits beside the check files and is optional. Without it, a check's own `slack:` route works as before.

```yaml
channels:
  team-slack: { slack: { webhook: "{{env.SLACK_WEBHOOK}}" }, default: true }
  oncall:
    pagerduty: { routingKey: "{{env.PD_ROUTING_KEY}}", severity: error, dedupKeyPrefix: checkout }
  api-team-mail:
    email: { smtp: "{{env.SMTP_URL}}", from: monitor@example.com, to: [api-team@example.com] }
  incident-hook: { webhook: { url: "{{env.HOOK_URL}}", secret: "{{env.HOOK_SECRET}}" } }
```

- A channel holds exactly one of `slack`, `email`, `pagerduty` or `webhook`, and may add `default: true`. Names follow the check-name pattern: lower-case letters, digits and `-`.
- Every secret-bearing value (`webhook`, `smtp`, `routingKey`, `url`, `secret`) must be exactly one `{{env.NAME}}`. A literal is refused with `Monitor/LiteralSecret` (an Error) and the file is not used for that run.
- Unknown keys are errors, not ignored. `stainlex monitor schema --settings` prints the schema for your editor.

A check picks channels with `alerts:`:

```yaml
name: checkout
alerts: [oncall, api-team-mail]
```

- A check with no `alerts:` goes to every channel marked `default: true`.
- `alerts: []` sends the check to no channel of `config.yml`.
- A name that `config.yml` does not define raises `Monitor/AlertChannelUnknown` (an Error) and the check is left out of the run.
- A check with both `slack:` and `alerts:` alerts through both.

## What each channel sends

Message channels send what the Slack card would show. The incident channels send only on a change.

| Channel | Sends | Details |
|---|---|---|
| Slack | one message per webhook per run: a card per check that failed, was skipped, recovered or missed runs, and passing checks under `notify: every-run` | unchanged from `slack:` |
| Email | the same content as one plain-text message per run | subject is the card's top line, at most 200 characters; no HTML part; recipients are the channel's `to` |
| PagerDuty | a `trigger` when a check changes to failing, a `resolve` when it passes again | Events API v2, `POST https://events.pagerduty.com/v2/enqueue` |
| Webhook | one JSON event per check change, plus `run.completed` under `notify: every-run` | signed with the Standard Webhooks scheme |

### Email

`smtp` is an `smtp://` or `smtps://` URL with credentials, kept in the variable. The port is 587 unless the URL names one (465 for `smtps://`). TLS is required: stainlex always issues STARTTLS, so a relay that refuses it, or whose certificate is not trusted, gets nothing sent in clear. The URL may carry no query string. Any relay that accepts SMTP works, including the relays of Amazon SES, SendGrid, Resend and Postmark ([M17 design §1.3](../../../wiki/07-implementation/phase-3/m17-monitor-gaps-design-v1.md): SES-SMTP, SG-SMTP, RS-SMTP, PM-SMTP).

A relay's `4xx` reply or a network error is retried; a `5xx` reply, an unset variable or an unusable URL is not. Email cannot be sent from Cloudflare Workers, which has no raw TCP: the delivery fails with "email is not supported on this runner". Use the webhook channel there.

### PagerDuty

`routingKey` is an Events API v2 integration key. `severity` is one of `critical`, `error`, `warning` or `info` and defaults to `error`. The incident key is `<dedupKeyPrefix>/<check>`, with the prefix `stainlex` unless you set one, so one failing check is one incident however many runs see it. A trigger carries the failing step and failure as the summary (at most 1,024 characters), the location and label as the source, and the run id and step in the details.

The state file keeps which channels have an open incident per check (`openIncidents`), so keep the state between runs as you already do. A trigger that was not delivered is sent again on the next failing run, and a resolve that was not delivered is sent again on the next passing run. Sources: PD-SEND, PD-REF and PD-OVR in the design, confirmed in [raw 14](../../../wiki/99-method/raw/14-monitor-gap-facts.md).

### Signed webhook

`url` and `secret` are references. The secret must be `whsec_` followed by non-empty base64; anything else fails the delivery without sending, and the reason names the variable, never its value. The body is `{ type, id, timestamp, data }`, where `type` is `check.failed`, `check.recovered`, `check.missedRuns` or `run.completed`, and `data` holds the run id, location, label, the check (name, status, failure summary, step, attempts, `failingSince`, `missedRuns`) and the report location.

`check.failed` is sent once, on the first failing run, like PagerDuty's trigger. Each request carries `webhook-id` (stable across retries), `webhook-timestamp` (Unix seconds) and `webhook-signature: v1,<base64>`, the HMAC-SHA256 of `<id>.<timestamp>.<body>` keyed with the base64-decoded secret ([Standard Webhooks](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md)). A receiver in Node:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function verify(secret, headers, body) {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false; // refuse replays
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest();
  return headers['webhook-signature'].split(' ').some((entry) => {
    const [version, signature] = entry.split(',');
    const given = Buffer.from(signature ?? '', 'base64');
    return version === 'v1' && given.length === expected.length && timingSafeEqual(given, expected);
  });
}
```

Pass the raw request body, not a re-serialised one.

## Retries and the breaker

A delivery that the provider asks to have again is retried at most twice, after its `Retry-After` or, when it sends none, 30 seconds. A `Retry-After` over 60 seconds is not waited for and fails the delivery with a reason that says so. A `429`, a `5xx` and a network error are retried for Slack, PagerDuty and webhooks; email follows the rules above.

Each channel also has a breaker for the run. Once one message on a channel ends retryable, that channel's remaining messages this run are sent once each with no waits, so a provider outage costs one retry budget per run, not one per message. Two messages to one Slack webhook are spaced about 1.1 seconds apart.

## See every failed delivery

Each message is recorded as a delivery in the run report (`deliveries[]`): the channel, its kind, the event, the checks it was about, a status (`sent`, `failed`, `notSent` or `deduplicated`, which means another location sent it under a [quorum](monitor-locations.md)), the attempts, the HTTP status and a redacted reason. The HTML report shows them, they go into the run history, and the check page of the dashboard lists the newest alerts sent.

A failed delivery also writes one line to stderr, whatever `--format` is, so it reaches Cloud Logging and Lambda logs:

```text
error: delivery failed: channel oncall, kind pagerduty, status failed, reason: PagerDuty asked to retry after 61 s, over the 60 s limit
```

A reason names a missing variable, never its value.

| Command | A failed delivery |
|---|---|
| `monitor run` | exits 1 and sets `isFailing` in the report |
| `monitor daemon` | prints the stderr line and carries on; the daemon never exits 1 itself |
| `monitor serve` | answers 200 with `deliveriesFailed` counting the undelivered messages, and writes the stderr line |

`--no-notify` sends nothing on any channel. Exit codes are in the [`monitor run` reference](../commands/monitor-run.md).

## Failed deliveries raise a diagnostic

Every failed delivery is also an Error diagnostic, so it fails `monitor run` with exit 1. `Monitor/AlertSecretMissing` is raised only when a channel's `{{env.NAME}}` secret names a variable that is not set or empty, so nothing was sent. `Monitor/AlertDeliveryFailed` is raised for every other failed delivery, and its reason says why. A message sent on purpose to nobody (`--no-notify`, or nothing to report) is `notSent`, not a failure.

## Channels in bundles and deploy files

`monitor bundle` copies `config.yml` into the bundle with the check files, and `monitor init` lists every `{{env.NAME}}` of its channels, and of the [heartbeat](monitor-heartbeat.md), among the secret slots of the deploy files, with no value: a masked parameter in the Lambda template, for one, and a `secrets.NAME` reference in a GitHub workflow. Set each in the platform's own way.

Cloudflare Workers has no raw TCP, so it cannot send SMTP. `monitor bundle --target cloudflare-workers` refuses a `config.yml` that holds an email channel with `Monitor/BundleChannelUnsupported`, names the channel, and writes nothing. Use a Slack, PagerDuty or webhook channel for that bundle, or bundle for `aws-lambda`.

## Channels from a Runscope import

`monitor import runscope` turns a bucket's notification settings into channels. A webhook becomes a webhook channel, with its URL and a signing secret read from `{{env.RUNSCOPE_...}}` variables you set, and a PagerDuty integration becomes a PagerDuty channel with its routing key read from a variable. The first Slack integration stays the check's own `slack:` route. The channels go into a new `monitors/config.yml`; when one exists it is never changed, and the report prints the block to add under "Add to config.yml". The checks that run in the environment list the channels in `alerts:`, and a channel no written check uses is left out. See [`monitor import runscope`](../commands/monitor-import-runscope.md).

Runscope holds no sender address, so no email channel is written. The recipients are a manual item in the report: add an email channel to `config.yml` by hand with your own SMTP URL as `{{env.NAME}}`, your sender as `from`, and those recipients, then list it in `alerts:`. The shapes of Runscope's webhook, PagerDuty and email fields are UNCONFIRMED until a real export is checked.

## See also

- [Keep API monitor run history and write a dashboard](monitor-history-and-dashboard.md)
- [Skip steps with conditions](monitor-conditions.md)
- [`monitor run`](../commands/monitor-run.md), [`monitor schema`](../commands/monitor-schema.md) and [`monitor explain`](../commands/monitor-explain.md)
