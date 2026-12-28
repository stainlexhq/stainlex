---
title: F50 status page design appendix 2 (v1) — codes, states, releases, sources, names to confirm
version: 1
status: draft 2026-12-28, awaiting review
---

# F50 status page design appendix 2

The second half of the shapes of the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the self-hosted
replacement for Atlassian Statuspage in stainlex, an open-source SDK generator with an API monitor. It continues the
[appendix](f50-status-page-design-appendix-v1.md) (§A to §G: tables, configuration, commands, routes, files). The design
is [part 1](f50-status-page-design-v1.md), [part 2](f50-status-page-design-2-v1.md) and [part
3](f50-status-page-design-3-v1.md).

## H. Diagnostic codes

One row each in the catalogue ([F4](../../02-spec/f04-diagnostics.md)), owner F50. Every message says what to do next.

| Code | Severity | When |
|---|---|---|
| `Status/ConfigInvalid` | Error | `status.yml` fails its schema; names the line and key |
| `Status/LiteralSecret` | Error | A secret is written out instead of `{{env.NAME}}` |
| `Status/SecretMissing` | Error | A named environment variable is not set. Names the part that is off because of it; the rest runs |
| `Status/HostsNotSeparate` | Error | Admin and page have the same host; or backup or monitor history is inside the public store |
| `Status/SharedProvider` | Warning | Page or admin share a provider or name server with an address the monitor checks |
| `Status/NodeTooOld` | Error | Node is older than 24.15 |
| `Status/DatabaseUnusable` | Error | Missing, damaged, locked by another server, or on a network disk |
| `Status/SchemaStepFailed` | Error | An upgrade step was rolled back; names the version to return to |
| `Status/StoreWithoutConditions` | Error | The public store ignored a conditional write |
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
| `Status/FeedQuiet` | Warning | The monitor's feed is older than three intervals |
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
| `Status/ImportIncomplete` | Warning | Something could not be carried; the report lists it |
| `Status/NotYetHonoured` | Warning | An imported setting belongs to a later release; names it |

## I. States

"Clock" is a time-based step, "signal" the rules of design §6.4. Any move not listed is refused.

**Incident**

| From | To | By | Notes |
|---|---|---|---|
| — | `draft` | signal, alert (R3) | Not public. The team is alerted |
| — | `investigating`, `identified`, `monitoring` | person, API, emergency, signal on an automatic component | Published |
| — | `resolved` | person (backfill), import | Never tells subscribers |
| `draft` | `investigating` (or any public state) | person | "Publish". Start is the first failure |
| `draft` | `withdrawn` | signal clears | |
| `withdrawn` | `resolved` | person | "Publish as a past incident". Never tells subscribers |
| `draft` | `dismissed` | person | No new draft until the signal has cleared |
| `withdrawn` | `draft` | signal, within 30 minutes | The same draft |
| `investigating`, `identified`, `monitoring` | each other | person, API, emergency | Any order |
| any public state | `resolved` | person, API, emergency; signal if still automatic | Claims on components end. If checks still fail, the button warns, and counts as dismissing this failure |
| `resolved` | any public state | person, API; signal within 30 minutes if automatic | Reopened |

`draft`, `withdrawn` and `dismissed` are never in a public file. Withdrawn and dismissed ones are deleted after 30 days.
In `/api/v2`, a resolved incident with a published postmortem has the state `postmortem`, as Statuspage's.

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

**Delivery:** `waiting` → `sending` → `sent`; `sending` → `waiting` (temporary failure, or a crash); `sending` →
`refused` (permanent); `waiting` → `replaced` (a newer update of the same incident), or `dropped` (4 hours old).

## J. Releases and milestones

| Release | Milestone | Ends with |
|---|---|---|
| Monitor groundwork | M22 | §G is in F48, useful without a status page |
| **Preview** | M23 the store, the rules, the page, publishing, `--without-admin` | A page run from the CLI alone |
| | M24 the admin, sign-in, incidents, downtime, the monitor link, RSS, the API for them; **security review by a person** | The first release: a team's page, without email |
| **Core** | M25 email subscribers, the queue, templates | People are told |
| | M26 import from Statuspage, postmortems, load and restore proof, **second review** | A Statuspage team can move |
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
| What Statuspage's `indicator` says under maintenance | A recorded page under maintenance; until then `none`, with its text |
| A one-day uptime request returns that day's figures | M26, against a trial page the user may open |
| Whether incident notices count as marketing under UK rules. The regulator's page refused our tool | The user's own adviser; the guide says so |
| Row and page sizes marked as estimates in design §18 | M23's load test |

## L. Names to confirm

| Name | What it is | Other choices |
|---|---|---|
| `stainlex status` | The command group, from the brief | `stainlex statuspage` |
| `status.yml` | The host's file | `status.config.yml`; `status/config.yml`, as `monitors/config.yml` |
| `--without-admin` | Write straight to the store | `--direct`, `--offline`, `--emergency` |
| `--drill` | Rehearse it | `--dry-run` with it |
| `sign-in-link` | First owner and emergency sign-in | `login-link`, `owner-link` |
| `downtime` in the CLI and admin, `maintenance` on the page and in JSON | The user's word for the team, Statuspage's word for readers | `maintenance` everywhere |
| Draft, withdrawn, dismissed | States before publishing | `suggested`, `expired`, `ignored` |
| Status feed, `history/feed/` | The monitor's new file | `history/current/` |
| `owner`, `editor`, `reader` | Roles | `admin`, `responder`, `viewer` |
| `@stainlex/status`, `-server`, `-runners` | Packages | `status-page`, … |
| `stainlex-status` | The image | one `stainlex` image for all |
| `claims` (a component's status held by an incident) | A word in code | `holds` |
| Preview | The release before Core | `beta`; 0.x numbers only |
| Conflict, catch up | Words on Home and in messages | `needs you`; `take in` |
