---
title: F50 status page design appendix 2 (v1) — the monitor, codes, states, releases, sources, names to confirm
version: 1
status: approved by the user 2026-12-29
---

# F50 status page design appendix 2

The second half of the shapes of the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the self-hosted
replacement for Atlassian Statuspage in stainlex, an open-source SDK generator with an API monitor. It continues the
[appendix](f50-status-page-design-appendix-v1.md) (§A to §F: tables, configuration, commands, routes, files). The design
is [part 1](f50-status-page-design-v1.md), [part 2](f50-status-page-design-2-v1.md) and [part
3](f50-status-page-design-3-v1.md).

## G. The monitor (M22)

| Gap today (survey) | Change to F48 |
|---|---|
| The start of an outage is lost on recovery | An outage log: check, location, start, end, failed runs, whether every one of them was only slow |
| Each channel works out "failed" for itself | One `failed` transition, computed once |
| Nothing is stored until the last check ends; a run cut at 300 s stores nothing | Results are written every 15 s; a run has a deadline, and checks not reached are stored as "not run" |
| 4 checks at a time | `--concurrency`, default 16: 100 hanging checks take 3.5 minutes, not 12.5 |
| One setting keeps raw records and daily figures; the summary rewritten each minute is 4.4 MB | Daily files of their own, kept 400 days: passed, failed, skipped, missed, and the latency counts the dashboard draws. The summary loses its days |
| `--dashboard s3://` writes a local folder; excerpts are always on for Lambda and Workers | Fixed |
| Escaping, bars and theme are not exported | Exported |

```text
history/feed/<location>.json   { schemaVersion, location, runId, writtenAt, nextRunBy, isRunFinished, minFailingLocations,
  hosts: [ "api.example.com" ],     the host names the checks called, each once, at most 50
  checks: { "<name>": { state: passing | failing | slow | skipped | notRun, since, runsInState, lastRunAt, intervalMs,
                         nextRunBy, recent: "pfppsppknp" (the last ten runs, newest last) } },
  outages: [ { check, startedAt, endedAt, failedRuns, isSlowOnly } ] }       newest 500
history/days/<location>/<yyyy-mm-dd>.json
  { schemaVersion, countedRuns: [ { runId, write } ], movedFromSummaryAt?,
    checks: { "<name>": { passed, failed, skipped, missed, latencyBuckets[16] } } }
history/summary/<location>.json   gains keepDays and daysUpdatedAt?; each check's `days` stays, as an empty list
```

| Field (added while building, 2026-12-29) | What it is for |
|---|---|
| `countedRuns` | The newest 20 runs the day counts, and which of its writes each is counted by. A run that writes again, whose answer was lost, or that another run overlapped, is counted once |
| `movedFromSummaryAt` | Which summary's figures of the day were moved in, so that they are moved once |
| `keepDays` | `history.keepDays` of the newest run: how many days the dashboard shows |
| `daysUpdatedAt` | While the summary still holds days: when they last changed, which is what `movedFromSummaryAt` names |

| State | Letter | The run |
|---|---|---|
| `passing` | `p` | Passed, on any attempt |
| `failing` | `f` | An assertion other than response time failed, or there was no answer |
| `slow` | `s` | **Only response-time assertions failed.** Becomes degraded performance |
| `skipped` | `k` | The check could not run, such as an unset variable |
| `notRun` | `n` | The deadline came first |

`k` and `n` say nothing about the service: they neither confirm nor clear, and are left out of "twice in a row" and of
the ten.

**The feed is private.** It holds check names and host names, never a path, a query, a port or a value that came from a
secret. It must never be in the public store (design §15); `doctor` checks.

**Daily figures in D1,** for a monitor that keeps its history there. One row per group of checks, location and day:

```sql
CREATE TABLE IF NOT EXISTS _stainlex_monitor_day (
  location TEXT NOT NULL, day TEXT NOT NULL, groupIndex INTEGER NOT NULL, document TEXT NOT NULL,
  PRIMARY KEY (location, day, groupIndex)
);
```

A group is the checks in name order, closed at 200 checks or 90,000 bytes, the limit the summary's chunks already use.
All rows of a location's day are replaced in one batch, so a check added at noon may move others without a loss.

| Against D1's limit (D1-LIM) | Sum | Room |
|---|---|---|
| 100 KB a statement, 2 MB a row | 200 checks with 16-letter names are 25 KB (measured on made-up data) | more than three times |
| Rows written: 100,000 a day free | One write a minute, one row and its key entry: 2,880 a day for up to 200 checks and one location; up to four times that with a write every 15 s | 11,520 at worst |
| 500 MB a database on the free plan | 25 KB x 400 days = 10 MB for 200 checks and one location | 1,000 checks in three locations: 152 MB |

A database made before M22 lacks this table. Until its owner creates it, the days stay in the summary and nothing is
lost. The first run of each UTC day at a location says so, with the command to run, in the Note
`Monitor/UpgradeStepNeeded`. An upgrade alarms nobody: the Note is no impairment, so the heartbeat goes on and the exit
code stays (ruled 2026-12-29). That D1 has no status feed is said the same way.

## H. Diagnostic codes

One row each in the catalogue ([F4](../../02-spec/f04-diagnostics.md)), owner F50. Every message says what to do next.

| Code | Severity | When |
|---|---|---|
| `Status/ConfigInvalid` | Error | `status.yml` fails its schema; names the line and key |
| `Status/LiteralSecret` | Error | A secret is written out instead of `{{env.NAME}}` |
| `Status/SecretMissing` | Error | A named environment variable is not set. Names the part that is off because of it; the rest runs |
| `Status/HostsNotSeparate` | Error | Admin and page have the same host; backup or monitor history is inside the public store; or the feed can be read without a key |
| `Status/SharedProvider` | Warning | Page or admin share a provider or name server with a host named in the monitor's feed |
| `Status/NodeTooOld` | Error | Node is older than 24.15 |
| `Status/DatabaseUnusable` | Error | Missing, damaged, locked by another server, on a network disk, or written by a newer stainlex |
| `Status/SchemaStepFailed` | Error | An upgrade step was rolled back; names the version to return to |
| `Status/EditedMeanwhile` | Error | The same thing was changed since the person looked, or the page kept changing through every retry; nothing was saved, and both texts are kept |
| `Status/ChangeIdReused` | Error | A change carries the id of an earlier, different one; nothing was saved |
| `Status/TargetMissing` | Error | A change names something that is not there, or that was deleted or archived; nothing was saved |
| `Status/ChangeRefused` | Error | A change does not fit what is there, such as a start date that would hide recorded downtime; names the reason, and nothing was saved |
| `Status/StoreWithoutConditions` | Error | The public store ignored a conditional write |
| `Status/StoreOnlyFromGoogle` | Warning | A store is `gs://`: it opens only on Google's machines, so `--without-admin` will not work from a laptop. Advises S3 or the R2 store |
| `Status/PublishFailed` | Error | A file could not be written; the last good page stays |
| `Status/PublishContended` | Warning | Five passes in a row met another writer |
| `Status/PublicAddressWrong` | Warning | The public address does not serve the store's front page, type, cache or cross-origin header |
| `Status/ForeignFile` | Warning | A published file was changed by someone else; it was put back |
| `Status/EmergencyTakenIn` | Note | Changes written without the admin were added |
| `Status/EmergencyConflict` | Error | A file in `emergency/` does not fit or cannot be read; waits for a person |
| `Status/EmergencyFieldRefused` | Error | `--without-admin` was given something that must not be public, or that this action does not take |
| `Status/NotCaughtUp` | Warning | Automatic steps are waiting for the store; names them |
| `Status/DatabaseBehind` | Error | The database is older than the page and no restore was started; nothing is published |
| `Status/OldPagesMissing` | Warning | `publish --to` could not copy older pages; gives the number |
| `Status/ModelTooNew` | Error | `--without-admin` found a page written by a newer stainlex; prints the command to use |
| `Status/AdminUnreachable` | Error | The CLI got no answer; prints the same command with `--without-admin` |
| `Status/FeedQuiet` | Warning | The monitor's feed says nothing after `nextRunBy`, the time by which its next run was due |
| `Status/CheckUnknown` | Warning | A component names a check the feed does not have, or one that cannot run |
| `Status/MailPaused` | Error | The provider refused the login or the rate; the queue waits |
| `Status/MailLimitLow` | Warning | One update to everyone would pass `email.perDay` |
| `Status/SenderNotVerified` | Error | No SPF or DMARC record, or the test email's DKIM signature is missing or leaves out an unsubscribe header. Sending is off |
| `Status/ProxyNotTrusted` | Warning | Requests carry `X-Forwarded-For` and `trustedProxies` is 0 |
| `Status/AlwaysOnline` | Note | Cloudflare serves the page; its Always Online setting must be off |
| `Status/AlertFailed` | Warning | The team could not be alerted on one channel |
| `Status/SignInMethodInvalid` | Error | A shared Microsoft issuer, a missing domain, an issuer that does not answer as itself |
| `Status/BackupMissing` | Warning | No good backup in the last day |
| `Status/DrillDue` | Note | No rehearsal of `--without-admin` in 90 days |
| `Status/DiskNearlyFull` | Warning | Less than 512 MB are free on the disk of the status database |
| `Status/ClockWrong` | Warning | The clock of the host is more than a minute from that of the page's server |
| `Status/CheckNotMade` | Warning, Note | `status doctor` could not make a check. Warning: the check itself failed. Note: it needs something else first, which another finding names, or only the machine itself can open an address |
| `Status/LinkedPageUnreadable` | Warning | Core: a status page on the list has given no state for 30 minutes; names it and the reason ([hub](f50-status-page-design-hub-v1.md)) |
| `Status/ImportIncomplete` | Warning | Something could not be carried; the report lists it |
| `Status/NotYetHonoured` | Warning | An imported setting belongs to a later release; names it |

## I. States

"Clock" is a time-based step, "signal" the rules of design §6.4. Any move not listed is refused.

**Incident**

| From | To | By | Notes |
|---|---|---|---|
| — | `draft` | signal, alert (R3) | Not public. The team is alerted |
| — | `investigating`, `identified`, `monitoring` | person, API, emergency, signal on an automatic component | Published |
| — | `resolved` | person, API (backfill), import | Never tells subscribers |
| `draft` | `investigating` (or any public state) | person, API | "Publish". Start is the first failure |
| `draft` | `investigating` | signal on an automatic component | Only a draft that has waited for the catch-up alone (design §6.6) |
| `draft` | `withdrawn` | signal clears | |
| `withdrawn` | `resolved` | person | "Publish as a past incident". Never tells subscribers |
| `draft` | `dismissed` | person, API | No new draft until the signal has cleared |
| `dismissed` | `investigating` (or any public state) | person, API | "Publish after all". Start is the first failure |
| `withdrawn` | `draft` | signal, within 30 minutes | The same draft |
| `investigating`, `identified`, `monitoring` | each other | person, API, emergency | Any order |
| any public state | `resolved` | person, API, emergency; signal if still automatic | Claims on components end. If checks still fail, the button warns, and counts as dismissing this failure |
| `resolved` | any public state | person, API; signal within 30 minutes if automatic | Reopened |

`draft`, `withdrawn` and `dismissed` are never in a public file. Withdrawn and dismissed ones are deleted after 30 days.
Deleting a backfilled incident takes its hours out of the uptime; deleting any other leaves them in.
In `/api/v2`, a resolved incident with a published postmortem has the state `postmortem`, as Statuspage's.
As built (task 1804, 2026-12-30): the page, the feeds and `site.json` have a postmortem only while the incident is resolved. Of one
that is open again the text waits for the next end. A correction keeps the day it came out, and the change log keeps the old text.
It can be taken back on the screen and with `DELETE P/incidents/{id}/postmortem` (204, as Statuspage's). The next pass then deletes every
older `site/<hash>.json` at once, as after a deleted incident, since those have the text too.

**Planned downtime**

| From | To | By | Notes |
|---|---|---|---|
| — | `scheduled` | person, API, emergency, import | |
| — | `in_progress` | person, API, emergency ("start now"), import | An import never tells anyone |
| — | `verifying`, `completed` | import | As it was in Statuspage |
| `scheduled` | `in_progress` | clock, person, API, emergency | Claims "under maintenance" if that switch is on |
| `in_progress` | `verifying` | person, API | Optional |
| `in_progress`, `verifying` | `completed` | clock, person, API, emergency | Clock waits while the checks still fail |
| `scheduled` | `completed` | clock | Only when automatic start was off: marked "ended, not confirmed" and the team told. Statuspage leaves it open |
| `scheduled`, `in_progress`, `verifying` | `cancelled` | person, API, emergency | Final |

The clock moves nothing until the admin has caught up (design §5.4). `completed` and `cancelled` are final; an emergency
file that asks otherwise is a conflict. `/api/v2` shows `cancelled` as `completed`.

**Signal, per component.** Worked out each minute from the feed's last ten runs of each of its checks.

| From | To | When |
|---|---|---|
| `unknown` | `passing` | Fresh passes, and no draft or incident of the signal is open |
| `unknown` | `clearing` | Fresh passes, and one is open. The clear time starts now |
| `unknown`, `passing` | `suspect` | A run fails |
| `suspect` | `passing` | The newest run passes and the rule below does not hold |
| `passing`, `suspect`, `clearing` | `failing` | A check failed twice in a row 2 minutes apart or more, or in 4 of its last 10 runs |
| `failing` | `clearing` | The newest run of every check passes |
| `clearing` | `failing` | A run fails before the clear time is over |
| `clearing` | `passing` | No failure for 5 minutes, and every check passed at least twice |
| any | `unknown` | The feed is quiet, or no check can run. An open incident is left as it is |

What follows from a **state**, looked at each minute, never from the move into it:

| State | And | Then |
|---|---|---|
| `failing` | Not covered (design §6.4) | Open a draft, join one, reopen one from the last 30 minutes, or publish if automatic |
| `failing` | Covered | Note it on the private timeline |
| `passing` | A draft of the signal is open | Withdraw it |
| `passing` | An incident still automatic is open | Resolve it |
| `passing` | An incident a person has touched is open | Suggest resolving, once |

**Subscriber:** `unconfirmed` → `active` (own confirmation) → `quarantined` (permanent failure) → `active` (put back, or
signed up again). `held` → `active` when its channel ships. Leaving deletes the row from any state.

As built (task 1786, 2026-12-30): "signed up again" means confirmed again. `POST /subscribe` takes the form only from the `Origin` of `publicUrl`, and lets that page
read the answer. Without a script the answer is a 303 to `#check-mail` on the page; to the page's script it is 204, 400 or 429.
Whatever depends on the address is done after the answer. The confirm page sends back the words it showed; if the choice has
changed since, it asks again. `subscriberUrl` on the host of the page or of the admin is `Status/HostsNotSeparate`. The port's
own style needs no script, so it serves none.

As built (task 1787, 2026-12-30): one `linkToken` is in all three links. `/leave/<token>` takes a POST from anywhere, counts it for no
limit, and says 200 for a link of nobody too, with a form (`POST /manage`) that has a new link sent. Its GET does not look the link
up. The port is also open while `email` is off, without `/subscribe` and `POST /manage`: an old link must still work. Whoever has
confirmed and signs up again gets the mail with the link to `/manage/<token>`; what was typed changes nothing. A saved choice
replaces `consentJson`; `confirmedAt` stays. The file of `/manage/<token>?download=json` has all we keep but the token. A mail is
read from the database just before it goes, so one that waits is not sent after its person has left.

As built (task 1788, 2026-12-30): every sign-up counts for the limit of the whole page, whether a mail follows or not, so the count
tells nothing of an address; over it `/subscribe` answers 429 and the team hears of it once an hour. The limit for an address holds
in any 24 hours, for the links to confirm and to change apart, and never shows. `POST /manage` has ten of its own for an IP address, and
is not paused. Only whole forms count: a mistyped address costs nothing and locks nobody out. A form with the hidden field `topic` filled gets the usual answer, and nothing is kept.

**Delivery:** `waiting` → `sending` → `sent`; `sending` → `waiting` (temporary failure, or a crash); `sending` →
`refused` (permanent) or `uncertain` (no answer to the whole message); `waiting` → `replaced` (a newer update of the same incident),
`expired` (4 hours old), or `dropped` (no news any more, not for this person any more, or restored from a backup).

As built (task 1791, 2026-12-30): `countsJson` has each state apart, so `expired`, `refused` and `uncertain` are what was lost or may be.
`mailPause` has one row from the first failure until a message is taken; `untilAt` says when the queue tries again, and `since` how long
the next pause is. One message never stops the queue: its first refusal keeps only itself and others that failed before (`isForAll` 0), and
another message is tried at once; when that fails too, all wait (`isForAll` 1). Until one is taken, one goes at a time, and links to one
person go last. What failed before goes last, and when others have gone since, its next refusal is its own: 1, 5, 15, 60 minutes. The team
hears once of each cause for which mail expired, and that it is over with the next notice that loses nobody. A refusal is permanent only by a known sign of a bad address (RFC 3463
`x.1.1`, `x.1.2`, `x.1.3`, `x.1.6`, `x.1.10`, `x.2.1`, or plain words): a limit can come as a 550 too, and would put every subscriber
aside. After 60 minutes a message is tried every 60 minutes, until it expires. Whoever has not confirmed is never quarantined.

As built (task 1793, 2026-12-30): `mailTest` keeps the last test email until it passes, and then which sender passed: one address and one
mail server. A change of either in `status.yml` needs its own test. Before that nothing goes to subscribers, and the page has no sign-up form:
it is byte for byte the page without email. The pages to confirm, change and leave always work, and whoever is signed up stays so.
The test email is known again by its own `List-Unsubscribe`, since providers replace the `Message-ID`; so the check also finds a provider
that replaces that header. Only a signature that the mailbox itself calls valid counts. A later test that fails switches nothing off.

As built (task 1794, 2026-12-30): every role opens `/subscribers`, and only an owner sees more than counts. What is typed or found stands in the
body of a form and never in an address; one person's screen is at `?person=<id>`. Everything an owner does there needs a fresh sign-in, the search
too. The team's changes have rows in the change log: `delete` and `putBack` of a `subscriber`, by the id alone. A deletion by the team leaves the hash with the
reason `deleted`. The CSV file begins with the columns of an import (`email`, `components`, `confirmed_at`, `consent_source`), then has
`consent_text`, `state`, `channel`, `other_address`, `signed_up_at` and `whole_page` (`yes` or `no`). `components` is empty for the whole page, else names with `; ` between
them, and a cell that begins with `=`, `+`, `-`, `@`, a tab or a line break has an apostrophe before it.

As built (task 1795, 2026-12-30): the API's calls for subscribers have the shapes of the [reference](https://developer.statuspage.io/) (version 1.0.0,
retrieved 2026-12-30) and take an `admin` key alone. `page` counts from 0 here, and the active ones come when a call does not say, as there. + `state` is in each answer. An
empty `components` means the whole page when `whole_page` is `true`. `skip_confirmation_notification` signs nobody up: the person is always asked. A call that adds somebody answers 422 for
an address that is subscribed or that has a hash in `suppression`, and while the test email has not passed; it answers 429 when the address was
asked a short while ago. It does not count for the 500 sign-ups an hour, or a script could close the form on the page. The proof says where the person was
asked for: the form, or the API. `PATCH` leaves the proof as it is.
Since the review (2026-12-30): an owner whose sign-in is older than an hour sees counts and one button. The tab of a person says
"Subscriber", as its title stays in the browser's history. The list goes on from the last row shown, and the API's with `after`, so that
nobody is missed when others leave. The API asks 500 people an hour for a page, a count of its own; then 429, and the team is told.

## J. Releases and milestones

| Release | Milestone | Ends with |
|---|---|---|
| Monitor groundwork | M22 | §G is in F48, useful without a status page |
| **Preview** | M23 the store, the rules, the page, publishing, `--without-admin` | A page made by a test seed and kept up from the CLI alone. The first page a person makes comes with M24 |
| | M24 the admin, sign-in, incidents, downtime, the monitor link, RSS, the API for them; **security review by a person** | The first release: a team's page, without email |
| **Core** | M25 email subscribers, the queue, templates | People are told |
| | M26 import from Statuspage, postmortems, the hub, load and restore proof, **second review** | A Statuspage team can move |
| **R2, Cloudflare, channels and comforts** | M27 the embed, calendar, corrections, the rest of the API and the small tools moved out of Core; SMS, webhook, Slack, Teams | |
| | M28 Cloudflare | The same product on Cloudflare |
| **R3, integrations and metrics** | M29 | |
| **R4, teams and look** | M30 | |
| **R5, private and audience pages** | M31 | Its own security review |

M23 to M39 also appear in old pages as the ids of phase 1 rulings; they are not milestones there. The order puts the
emergency way of writing in M23, before the admin, so that it is a base and not an afterthought.

## K. Sources and what is not confirmed

All read 2026-12-28. Facts already in raw 12, 15 and 16 are cited there.

| Key | Source |
|---|---|
| N-SQL24, N-SQL26 | https://nodejs.org/docs/latest-v24.x/api/sqlite.html, https://nodejs.org/docs/latest-v26.x/api/sqlite.html |
| SQ-WAL | https://www.sqlite.org/wal.html |
| D1-BATCH, D1-LIM, D1-PRICE | https://developers.cloudflare.com/d1/worker-api/d1-database/, https://developers.cloudflare.com/d1/platform/limits/, https://developers.cloudflare.com/d1/platform/pricing/ |
| W-LIM | https://developers.cloudflare.com/workers/platform/limits/ |
| CF-MAIL | https://developers.cloudflare.com/email-service/, its `/platform/limits/`, `/platform/pricing/` and `/reference/headers/` pages |
| CF-CACHE | https://developers.cloudflare.com/cache/concepts/default-cache-behavior/, https://developers.cloudflare.com/r2/buckets/public-buckets/ |
| S3-COND, S3-CONS | https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html, https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html#ConsistencyModel |
| R2-S3, GCS-COND | https://developers.cloudflare.com/r2/api/s3/api/, https://docs.cloud.google.com/storage/docs/request-preconditions |
| CF-ROOT, CF-EXP | https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DefaultRootObject.html, https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html |
| OIDC-LIB, MM-SAFE | https://github.com/panva/openid-client, https://github.com/micromark/micromark#security (versions and licences from the npm registry) |
| GOOG, MS-ID | https://developers.google.com/identity/openid-connect/openid-connect, https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference |
| GH-ORG, GH-TEAM, GH-REST | https://docs.github.com/en/rest/orgs/members, https://docs.github.com/en/rest/teams/members, https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions |
| OW-CSRF, OW-SES | https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html, https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html |
| CADDY | https://caddyserver.com/docs/automatic-https |
| RFC-8058, SES-SUP | https://www.rfc-editor.org/rfc/rfc8058.txt, https://docs.aws.amazon.com/ses/latest/dg/sending-email-suppression-list.html |
| DEX, PD-SIG | https://dexidp.io/docs/connectors/saml/, https://docs.pagerduty.com/developer/verifying-webhook-signatures |
| GDPR-7 | https://gdpr-info.eu/art-7-gdpr/ (unofficial copy) |

**UNCONFIRMED, with who settles it**

| Item | Settled by |
|---|---|
| D1 takes the schema as written (partial indexes, `RETURNING`, row-value `IN`) | A spike before release R2 |
| The R2 store with a custom domain serves `/` only through a rewrite rule | The same spike; `doctor` checks it anyway |
| Whether each S3-compatible store honours conditional writes | The start-up test, on the user's store |
| ~~What Statuspage's `indicator` says under maintenance~~ | Settled 2026-12-30 (task 1800): `maintenance`, a fifth value ([raw 18](../../99-method/raw/18-statuspage-import-answers.md)). Our `/api/v2` says the same, with the text "Service Under Maintenance", and the hub reads it; pages of ours from before that day say `none` |
| ~~A one-day uptime request returns that day's figures~~ | Settled 2026-12-30 (task 1800): it does, to the second (raw 18 §1) |
| Whether incident notices count as marketing under UK rules. The regulator's page refused our tool | The user's own adviser; the guide says so |
| Row and page sizes marked as estimates in design §18 | M23's load test |

## L. Names, confirmed 2026-12-29

The user kept the names of the first column.

| Name | What it is | Other choices |
|---|---|---|
| `stainlex status` | The command group, from the brief | `stainlex statuspage` |
| `status.yml` | The host's file | `status.config.yml`; `status/config.yml`, as `monitors/config.yml` |
| `--without-admin` | Write straight to the store | `--direct`, `--offline`, `--emergency` |
| `--drill` | Rehearse it | `--dry-run` with it |
| `STAINLEX_STATUS_S3_*`, `STAINLEX_STATUS_BACKUP_S3_*` | The keys of the page's store and of the backup store, in the host's `.env` | `STAINLEX_STATUS_STORE_*`, `STAINLEX_STATUS_BACKUP_*` |
| `sign-in-link` | First owner and emergency sign-in | `login-link`, `owner-link` |
| `downtime` in the CLI and admin, `maintenance` on the page and in JSON | The user's word for the team, Statuspage's word for readers | `maintenance` everywhere |
| Draft, withdrawn, dismissed | States before publishing | `suggested`, `expired`, `ignored` |
| Status feed, `history/feed/` | The monitor's new file | `history/current/` |
| `owner`, `editor`, `viewer` | Roles | `admin`, `responder`, `viewer` |
| `@stainlex/status`, `-server`, `-runners` | Packages | `status-page`, … |
| `stainlex-status` | The image | one `stainlex` image for all |
| `claims` (a component's status held by an incident) | A word in code | `holds` |
| Preview | The release before Core | `beta`; 0.x numbers only |
| Conflict, catch up | Words on Home and in messages | `needs you`; `take in` |

**The hub, confirmed 2026-12-30.** The user chose "Status hub" and approved the hub; the others follow from it.

| Name | What it is | Other choices |
|---|---|---|
| "Status hub" | The screen: menu, heading and the way back to it; its address `/status-hub` | "Linked pages" |
| "Status pages" | The title readers see over the list until the team gives one | — |
| `stainlex status hub` | The commands | `status linked` |
| `linkedPage`, `linked_pages` | In code, in the API and in the JSON | `hubPage`, `externalPage` |
| "No information" | The state of a page that does not answer; the word the uptime bars have already | "Unknown" |
