---
title: stainlex status, a guide for AI agents
---
# stainlex status: a guide for AI agents

This page is for an agent that has nothing else to go on. Follow it and you can set up a status page, read it, and tell
its readers about an incident or planned downtime.

A status page has two parts. The **page** is plain files in a store, which readers open. The **admin** is a server where
the team writes. You change the page through the admin's API. In about a minute the change is public, and people act on
it. So write only what you were asked to write, or what you know to be true.

## 1. What needs a person

Ask your user for these. Do not look for a way around them.

- **The first sign-in.** `stainlex status sign-in-link` prints a link that signs somebody in to the admin. Whoever has it
  is let in, so let your user run the command, and never open such a link yourself.
- **The first publish.** The page's name and components are written in the admin, on the screen behind that link.
- **Your key.** An owner makes it in the admin, under **People and keys**, **Make a key**. Ask for **Write**, never for
  **Admin**. It is shown once and ends after 30, 90 or 365 days. It never does more than the person who made it may.
- **Whether to publish.** Unless you were told that you may publish by yourself, show your user what `preview` in section 4
  gives first.
- **Emails to subscribers.** An owner sends a [test email](../cli/guides/status-page-email.md#4-send-the-test-email-first) and pastes
  its headers. Before that nobody gets a status update by email.
- **Moving from Atlassian Statuspage.** It needs a key that opens a whole account there, and it brings people's addresses over.
  Give your user [the steps](../cli/quickstarts/migrate-from-statuspage.md), and never ask for that key.
- **Moving from Instatus.** The same holds: the key reads what the public page does not show, and people's addresses come over.
  Give your user [the steps](../cli/quickstarts/migrate-from-instatus.md), and never ask for that key. Whether subscribers are kept
  or asked first is for your user to decide, never for you.
- **Going back to a backup.** `status restore` replaces the database, and an owner has to look at the page after it. Until
  then no key works: every call gets a 403 that says so. Wait for your user.

AI agents wrote the status page, automated tests check it, and no outside person has reviewed its security yet. Tell your user
so before they put the admin on the internet, with
[what to do until then](../cli/guides/status-page-hosting.md#before-you-put-the-admin-on-the-internet). Never call it safe or secure.

From version 0.6 on, the server also stores the email addresses of subscribers, and its backups keep them for up to 14 days after
somebody has left. Tell your user that too before they switch emails on or import a list. Never read, print or export subscribers,
unless your user asks for exactly that.

Keep the key in an environment variable. Never write it into a file, a log, a report or a commit.

## 2. Set up a page

Do this only when your user asks for a new page. Run it in an empty folder. It asks nothing when there is no terminal:

```sh
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" ghcr.io/stainlexhq/stainlex-status init --store ./page
```

In PowerShell:

```powershell
docker run --rm -v "${PWD}:/work" ghcr.io/stainlexhq/stainlex-status init --store ./page
```

That is a page on this machine alone. For a real one, name the page, the admin and a store, and pass the store's key on
from your environment, by name:

```sh
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" -e STAINLEX_STATUS_S3_ENDPOINT -e STAINLEX_STATUS_S3_ACCESS_KEY_ID -e STAINLEX_STATUS_S3_SECRET_ACCESS_KEY ghcr.io/stainlexhq/stainlex-status --format json init --page status.example.com --admin status-admin.example.net --store s3://acme-status
```

In PowerShell:

```powershell
docker run --rm -v "${PWD}:/work" -e STAINLEX_STATUS_S3_ENDPOINT -e STAINLEX_STATUS_S3_ACCESS_KEY_ID -e STAINLEX_STATUS_S3_SECRET_ACCESS_KEY ghcr.io/stainlexhq/stainlex-status --format json init --page status.example.com --admin status-admin.example.net --store s3://acme-status
```

It writes `status.yml`, `compose.yml`, `.env` and `monitors/status-page.monitor.yml`, and never over a file. With
`--format json` it prints `{plannedPaths, writtenPaths, diagnostics, isFailing, publicUrl, nextCommand}`. If `isFailing` is
`true`, nothing was written, and `diagnostics` says why. `Status/PublicAddressWrong` is a warning: the files were written,
and the page's address does not show the store yet. `.env` holds the key, so never commit it or print it.

Start it, and give your user the second command to run:

```sh
docker compose up -d --wait
docker compose exec status stainlex status sign-in-link --email ada@example.com
```

Where to put a real page, and why not beside the product: [Host your status page](../cli/guides/status-page-hosting.md).

## 3. Read the page

The public files need no key. They have the shapes of Statuspage's `/api/v2`, and you may read them as often as you like:

```sh
curl -sS https://status.example.com/api/v2/summary.json
```

In PowerShell:

```powershell
Invoke-RestMethod https://status.example.com/api/v2/summary.json
```

| File | Holds |
|---|---|
| `/api/v2/summary.json` | the page, its components, open incidents and downtime to come |
| `/api/v2/status.json` | one word for the whole page |
| `/api/v2/components.json` | the components |
| `/api/v2/incidents.json`, `/api/v2/incidents/unresolved.json` | the newest incidents; the open ones |
| `/api/v2/scheduled-maintenances.json`, with `/upcoming.json` and `/active.json` | planned downtime |
| `/history.rss`, `/history.atom` | the same for feed readers |

They are up to a minute old. For what holds now, ask the API.

## 4. Call the API

The API is at the admin's address, under the id of the page. `page.id` in `summary.json` is that id.

```sh
export STATUS_API=https://status-admin.example.net/v1/pages/9l78h2ynr3qs
export STATUS_KEY=the-key-you-were-given
curl -sS "$STATUS_API/components" -H "Authorization: OAuth $STATUS_KEY"
```

In PowerShell:

```powershell
$env:STATUS_API = "https://status-admin.example.net/v1/pages/9l78h2ynr3qs"
$env:STATUS_KEY = "the-key-you-were-given"
Invoke-RestMethod "$env:STATUS_API/components" -Headers @{ Authorization = "OAuth $env:STATUS_KEY" }
```

Each component has an `id`, a `name` and a `status`. The examples below use the id `65osv1ztfn5c`. `Bearer` works in
place of `OAuth`.

The API has the calls and names of Statuspage's own, so a script for that needs a new address and key. Send JSON with
`Content-Type: application/json`. This page shows the calls you need most. [The status page API](../cli/guides/status-page-api.md)
has every call and field, and somebody who is signed in to the admin can download it as `openapi.json` under **API**.

### Look before you publish

`preview` takes what a new incident takes, and writes nothing. `html` in its answer is what readers would see:

```sh
curl -sS -X POST "$STATUS_API/incidents/preview" -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' -d '{"incident": {"name": "Some card payments are failing", "status": "investigating", "body": "We are looking into it.", "components": {"65osv1ztfn5c": "partial_outage"}}}'
```

In PowerShell:

```powershell
Invoke-RestMethod "$env:STATUS_API/incidents/preview" -Method POST -Headers @{ Authorization = "OAuth $env:STATUS_KEY" } -ContentType 'application/json' -Body '{"incident": {"name": "Some card payments are failing", "status": "investigating", "body": "We are looking into it.", "components": {"65osv1ztfn5c": "partial_outage"}}}'
```

### Open an incident

```sh
curl -sS -X POST "$STATUS_API/incidents" -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' -H 'Idempotency-Key: card-payments-2026-12-29' -d '{"incident": {"name": "Some card payments are failing", "status": "investigating", "body": "We are looking into it.", "components": {"65osv1ztfn5c": "partial_outage"}}}'
```

In PowerShell:

```powershell
Invoke-RestMethod "$env:STATUS_API/incidents" -Method POST -Headers @{ Authorization = "OAuth $env:STATUS_KEY"; 'Idempotency-Key' = 'card-payments-2026-12-29' } -ContentType 'application/json' -Body '{"incident": {"name": "Some card payments are failing", "status": "investigating", "body": "We are looking into it.", "components": {"65osv1ztfn5c": "partial_outage"}}}'
```

It answers 201 with the incident. Keep its `id`. `shortlink` is its public address.

**Always send an `Idempotency-Key` with a call that writes.** It is any text of up to 255 characters. If you get no
answer, send the same call with the same key again: it is done once, and you get the first answer. Use a new key for each
new thing.

### Write updates, and resolve it

```sh
curl -sS -X PATCH "$STATUS_API/incidents/ie8t5zes5dch" -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' -H 'Idempotency-Key: card-payments-2026-12-29-found' -d '{"incident": {"status": "identified", "body": "A provider is down. We are switching to another one."}}'
curl -sS -X PATCH "$STATUS_API/incidents/ie8t5zes5dch" -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' -H 'Idempotency-Key: card-payments-2026-12-29-over' -d '{"incident": {"status": "resolved", "body": "Card payments work again."}}'
```

In PowerShell:

```powershell
Invoke-RestMethod "$env:STATUS_API/incidents/ie8t5zes5dch" -Method PATCH -Headers @{ Authorization = "OAuth $env:STATUS_KEY"; 'Idempotency-Key' = 'card-payments-2026-12-29-found' } -ContentType 'application/json' -Body '{"incident": {"status": "identified", "body": "A provider is down. We are switching to another one."}}'
Invoke-RestMethod "$env:STATUS_API/incidents/ie8t5zes5dch" -Method PATCH -Headers @{ Authorization = "OAuth $env:STATUS_KEY"; 'Idempotency-Key' = 'card-payments-2026-12-29-over' } -ContentType 'application/json' -Body '{"incident": {"status": "resolved", "body": "Card payments work again."}}'
```

- `status` is `investigating`, `identified`, `monitoring` or `resolved`.
- Without `components`, they stay as they are. When the incident is resolved they go back to working, unless something
  else that is open says otherwise.
- Resolve an incident only when it is over. Ask when you do not know.

### Plan downtime

Planned downtime is an incident with a start and an end. Give both with their offset from UTC:

```sh
curl -sS -X POST "$STATUS_API/incidents" -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' -H 'Idempotency-Key: database-2027-01-10' -d '{"incident": {"name": "Database upgrade", "body": "Payments stop for up to an hour.", "scheduled_for": "2027-01-10T22:00:00Z", "scheduled_until": "2027-01-10T23:00:00Z", "component_ids": ["65osv1ztfn5c"]}}'
```

In PowerShell:

```powershell
Invoke-RestMethod "$env:STATUS_API/incidents" -Method POST -Headers @{ Authorization = "OAuth $env:STATUS_KEY"; 'Idempotency-Key' = 'database-2027-01-10' } -ContentType 'application/json' -Body '{"incident": {"name": "Database upgrade", "body": "Payments stop for up to an hour.", "scheduled_for": "2027-01-10T22:00:00Z", "scheduled_until": "2027-01-10T23:00:00Z", "component_ids": ["65osv1ztfn5c"]}}'
```

- It starts and ends by itself. With `"scheduled_auto_in_progress": false` or `"scheduled_auto_completed": false` it does
  not, and somebody sends `"status": "in_progress"` or `"status": "completed"`.
- `body` is needed. Readers see it at once.
- To give it another end: `POST …/incidents/<id>/extend` with `{"incident": {"scheduled_until": "…"}}`.
- To cancel it: `POST …/incidents/<id>/cancel`. A `body` that you send becomes the last update.

### Drafts from the monitor

When a check keeps failing, the admin prepares a draft of an incident. Readers do not see it. Look for one before you open an
incident of your own, and publish that one:

```sh
curl -sS "$STATUS_API/drafts" -H "Authorization: OAuth $STATUS_KEY"
curl -sS -X POST "$STATUS_API/drafts/q7n4c1x8r2vd/publish" -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' -H 'Idempotency-Key: draft-q7n4c1x8r2vd' -d '{"incident": {"name": "Some card payments are failing", "body": "We are looking into it."}}'
```

In PowerShell:

```powershell
Invoke-RestMethod "$env:STATUS_API/drafts" -Headers @{ Authorization = "OAuth $env:STATUS_KEY" }
Invoke-RestMethod "$env:STATUS_API/drafts/q7n4c1x8r2vd/publish" -Method POST -Headers @{ Authorization = "OAuth $env:STATUS_KEY"; 'Idempotency-Key' = 'draft-q7n4c1x8r2vd' } -ContentType 'application/json' -Body '{"incident": {"name": "Some card payments are failing", "body": "We are looking into it."}}'
```

Without a body it is published with its own text. `POST …/drafts/<id>/dismiss` keeps it off the page. That is a decision
for your user: no new draft comes while the same failure goes on. A draft does not say
which check fails; the alert to the team does. Never put a check's name or an error into a text for readers.

A component can also publish its incidents by itself. Once you change such an incident, it is no longer resolved by itself,
so resolve it when it is over. [From a failing check to an incident](../cli/guides/status-page-monitor.md) has the rules.

### List other status pages

The page can list the status pages of other products or suppliers, each with its state. Look the addresses up first, which
saves nothing, and show your user what was found:

```sh
curl -sS -X POST "$STATUS_API/linked-pages/preview" -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' -d '{"addresses": ["status.supplier.example", "health.supplier.example"]}'
curl -sS -X POST "$STATUS_API/linked-pages" -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' -H 'Idempotency-Key: list-supplier' -d '{"linked_page": {"url": "status.supplier.example", "group": "Suppliers"}}'
```

In PowerShell:

```powershell
Invoke-RestMethod "$env:STATUS_API/linked-pages/preview" -Method POST -Headers @{ Authorization = "OAuth $env:STATUS_KEY" } -ContentType 'application/json' -Body '{"addresses": ["status.supplier.example", "health.supplier.example"]}'
Invoke-RestMethod "$env:STATUS_API/linked-pages" -Method POST -Headers @{ Authorization = "OAuth $env:STATUS_KEY"; 'Idempotency-Key' = 'list-supplier' } -ContentType 'application/json' -Body '{"linked_page": {"url": "status.supplier.example", "group": "Suppliers"}}'
```

`refusal` says why an address cannot be added. A page whose `status` is `null` can only be a link: send `"is_read": false`.
One look-up runs at a time, so after a 429 wait as long as `Retry-After` says. With a shell, `stainlex status hub add` does
all of it. [List other status pages](../cli/guides/status-page-hub.md) has the rules.

### The same from the command line

If you have a shell with stainlex, these commands do the same through the API. They take the key from `STAINLEX_STATUS_TOKEN`,
find components by name, and never ask:

```sh
stainlex status incident open "Some card payments are failing" --component payments=partial --admin https://status-admin.example.net --dry-run
stainlex status incident open "Some card payments are failing" --component payments=partial --admin https://status-admin.example.net
stainlex status incident update --state identified --message "A provider is down." --admin https://status-admin.example.net
stainlex status incident resolve --message "Card payments work again." --admin https://status-admin.example.net
stainlex status downtime add "Database upgrade" --component payments --start 2027-01-10T22:00Z --for 1h --admin https://status-admin.example.net
stainlex status draft list --admin https://status-admin.example.net
```

`--dry-run` shows what readers would see and writes nothing. `--tell none` emails nobody. `--format json` gives one
document. When the admin does not answer, the error holds the same line with `--without-admin`, which writes to the page's store with the store's key. Run that
line only if your user agreed to it: everything it writes is public at once. The
[runbook](../cli/guides/status-page-outage.md) has the steps.

### What holds for all calls

- The status of a component is `operational`, `degraded_performance`, `partial_outage`, `major_outage` or
  `under_maintenance`. Setting it on the component changes the page without an incident, and it stays until somebody sets it
  back. To tell readers what is going on, open an incident.
- Lists give 100 entries at most. `page` and `per_page` go through them; for `GET /incidents` the second is `limit`.
- An incident that is over can be added to the history: `"backfilled": true`, with `started_at` and `resolved_at`.
- **Correct a mistake with a new update.** `DELETE` takes an incident out of the page, the feeds and the history. Do that
  only when your user says so.
- **What you publish goes out by email too,** once your user has set emails up. An email cannot be taken back. With
  `"deliver_notifications": false` nobody is told. The answer has `people_told`: how many people are told of the change, and
  `null` while no emails go out. Say no more than that to your user.
- Keys of Statuspage that this API does not fill, such as those for postmortems and tweets, are in the answers as `null`,
  `false` or empty. A postmortem is written in the admin, on a resolved incident.
  `DELETE /incidents/{id}/postmortem` takes it back; do that only when your user says so.

### When readers do not get it

The answer to a call that changes the page has `publishing_problem`. It is `null` when all is well, and readers see the change
in about a minute. Otherwise your change is saved, but readers do not get it, and the text says why and what helps. Do not send
the change again. Tell your user what the text says. `DELETE` of a component has no body, and says it in the header
`Publishing-Problem`.

### When a call fails

The answer is `{"message": "…"}`, and the message says what to do.

| Status | Means | Do |
|---|---|---|
| 400 | the request could not be read | correct the JSON or its `Content-Type` |
| 401 | no key, or one that has ended | ask an owner for a key |
| 403 | the key may not do this | ask an owner; do not look for another key |
| 404 | no such page, incident or component | check the ids |
| 422 | it does not fit, and nothing was saved | read the message, correct the call, and send it with a new `Idempotency-Key` |
| 429 | over 60 calls a minute, or the page is being changed | wait for the seconds of `Retry-After`, then send the same call |
| 500 | a fault of the admin | send the same call again in a minute |

If the admin does not answer at all, the page is still there for readers. Tell your user at once. The page can then be changed
only [without the admin](../cli/guides/status-page-outage.md#without-the-admin), with the key of its store.

## 5. What to write

- Say what readers notice, and not what broke inside: "Some card payments are failing", not "pod restarts in eu-west-1".
- One or two short sentences. Say what is affected, since when, and what still works.
- Say what you know. No guesses about the cause, and no promise of a time that nobody gave you.
- Name no customer, colleague, host name or internal system. Everything in `name` and `body` is public.
- Markdown works in `body`. HTML does not.

## 6. The commands on the host

They run on the server, in the folder of `compose.yml`. Put `docker compose exec status` in front. When something is wrong,
begin with `doctor`: it checks everything, and each finding has one next step.

```sh
docker compose exec status stainlex status doctor --format json
```

It prints `{schemaVersion, checks, isFailing}`. Each check has `findings` of `{code, severity, problem, nextStep}`. While the
admin is down, use `docker compose run --rm status doctor --format json`.

| Command | Does |
|---|---|
| `stainlex status doctor` | says what is wrong and what to do; changes nothing but a test file in the stores |
| `stainlex status schema` | prints the JSON schema of `status.yml`; needs no server |
| `stainlex status publish --dry-run` | lists what a publish would change |
| `stainlex status preview --out <folder>` | writes the whole page to a folder, and publishes nothing |
| `stainlex status backup` | makes a backup now; do it before you change something on the server |
| `stainlex status export` | prints everything as JSON, with the names and addresses of the team and of the subscribers |
| `stainlex status restore`, `stainlex status sign-in-link`, `stainlex status subscribers`, `stainlex status import statuspage`, `stainlex status import instatus` | for your user, not for you: the last three bring in, print and delete personal data |

The server publishes every change by itself, so you need no command for that. Never delete the volume `status-state`: the
database is in it. Backups, upgrades and going back are in [Look after your status page](../cli/guides/status-page-care.md). Every flag is in the [CLI reference](../cli/commands/status.md).

## 7. The Status diagnostics

`doctor` and `docker compose logs status` show them, and Home in the admin shows what is not working. A setting that is wrong
switches off its own part and nothing else.

| Code | Fix |
|---|---|
| `Status/ConfigInvalid` | `status.yml` breaks its schema. The message names the line and what was expected. |
| `Status/LiteralSecret` | A secret is written out in `status.yml`. Write `"{{env.NAME}}"`, put the value into `.env`, and make a new secret. |
| `Status/SecretMissing` | The variable that it names is not set. Add it to `.env`. For a store, half of its key is missing. |
| `Status/HostsNotSeparate` | The page and the admin have the same host, or a private store is inside the public one. Give each its own. |
| `Status/SignInMethodInvalid` | A provider's settings would let strangers in, or its issuer calls itself something else. The message says which. |
| `Status/StoreWithoutConditions` | The store ignores conditional writes, so updates could get lost. Use another store. |
| `Status/StoreOnlyFromGoogle` | A `gs://` store opens only on Google's machines. Run the admin there, or use an `s3://` store. |
| `Status/PublicAddressWrong` | The page's address does not show the store as it should. The message lists what is wrong at the store or its CDN. |
| `Status/PublishFailed` | The store took no file. Check its name, its key and what the key may do. Readers keep the last page. |
| `Status/PublishContended` | Something else publishes to the same store. Find it and stop it. |
| `Status/ForeignFile` | Somebody else changed a published file. It was put back. |
| `Status/OldPagesMissing` | `status publish` could not copy some old pages to the new store. Run it again when the page's address answers. |
| `Status/ModelTooNew` | A newer stainlex published this page. Use that version or a newer one. |
| `Status/DatabaseUnusable` | The database is missing, damaged, not on a local disk, or written by a newer stainlex. The message says which. |
| `Status/SchemaStepFailed` | An upgrade was undone. Go back to the version that the message names. |
| `Status/NodeTooOld` | Without Docker, the host commands need Node 24.15 or newer. |
| `Status/FeedQuiet` | The monitor's feed is missing or silent. Check `monitorHistory`, and that the monitor runs. |
| `Status/CheckUnknown` | A component names a check that the monitor does not have or cannot run. |
| `Status/AlertFailed` | The team could not be told on one channel. Check `teamAlerts` and `email`. |
| `Status/NotCaughtUp` | Downtime does not start or end by itself just now. The message names what waits. An editor can do it in the admin. |
| `Status/AdminUnreachable` | The admin does not answer. Start it with `docker compose up -d`, and look at its log. If the server listens on another port than 8080, give `doctor` that port with `--admin-port`. |
| `Status/BackupMissing` | There is no good backup of the last day, or no `backupTo`. Set it, or read why the last one failed. |
| `Status/SharedProvider` | The page or the admin shares a provider or name server with your product. Your user decides whether to move it. |
| `Status/ProxyNotTrusted` | There is a proxy in front of the admin and `trustedProxies` is 0, or fewer addresses arrive than it counts. Set it to the number of proxies. With a CDN in front, the proxy in `compose.yml` [must be told whom to trust](../cli/guides/status-page-hosting.md#behind-a-cdn-or-another-proxy). |
| `Status/AlwaysOnline` | Cloudflare serves the page. Its Always Online setting must be off. Your user can see it, and you cannot. |
| `Status/MailPaused` | The email provider refuses the login or says that a limit is reached. Emails wait up to four hours and go out by themselves. Your user looks at the provider, or corrects `email.smtpUrl`. |
| `Status/MailLimitLow` | One update goes to more people than `email.perDay`. Your user asks the provider for a higher limit. |
| `Status/SenderNotVerified` | The domain of `email.from` has no SPF or DMARC record, or no test email has passed. Your user follows [status updates by email](../cli/guides/status-page-email.md). |
| `Status/LinkedPageUnreadable` | A page on the status hub has given no state for 30 minutes. Look at its address, or remove it with `stainlex status hub remove`. |
| `Status/ImportIncomplete` | In the report of an import: this stays at the old service, Statuspage or Instatus. The text says what to do. |
| `Status/NotYetHonoured` | In the report of an import: this waits for a later release. |
| `Status/DrillDue` | Nobody has rehearsed writing without the admin for 90 days. Give your user the command that `doctor` prints. |
| `Status/DatabaseBehind` | The page has changes that this database lacks. If it is an old copy, your user runs `status restore` on it. If nobody replaced the database, somebody else may have the key of the `publishTo` store: your user makes a new key, then puts an earlier `publish.json` back. If `status publish --to` says it, it could not read the page of today; `--allow-older` is for your user to decide. |
| `Status/EmergencyFieldRefused` | A command with `--without-admin` got something that it does not take. The message names it. Nothing was written. |
| `Status/EmergencyTakenIn` | Changes made without the admin are in the database now. Nothing to do, if somebody of the team made them. Else somebody has the key of the `publishTo` store: make a new one, and take the changes back. |
| `Status/EmergencyConflict` | A change made without the admin did not fit. A person decides about it in the admin, under `/log`. |
| `Status/DiskNearlyFull` | Less than 512 MB are free where the database is. Free some space, or your user gets a larger disk. |
| `Status/ClockWrong` | The server's clock is more than a minute off. Switch on NTP. |
| `Status/CheckNotMade` | `doctor` could not make a check. First do what its other findings say, then run it again. |
| `Status/ChangeRefused`, `Status/ChangeIdReused`, `Status/EditedMeanwhile`, `Status/TargetMissing` | A change was not saved. Over the API you get their message as a 404, 422 or 429, without the code. |

## 8. The whole loop, in order

1. Read `summary.json` and `drafts`: is there an incident or a draft about this already? Then use that one.
2. Read `components`, and pick the ones that readers would notice.
3. `preview`, and show your user.
4. `POST /incidents` with an `Idempotency-Key`. Give your user the `shortlink`.
5. An update whenever you know something new. Then `resolved`, when somebody confirms that it is over.
