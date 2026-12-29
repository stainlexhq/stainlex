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
  **Admin**. It is shown once and ends after 30, 90 or 365 days.
- **Whether to publish.** Unless you were told that you may publish by yourself, show your user the preview of section 4
  first.

Keep the key in an environment variable. Never write it into a file, a log, a report or a commit.

## 2. Set up a page

Do this only when your user asks for a new page. Run it in an empty folder. It asks nothing when there is no terminal:

```sh
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" ghcr.io/stainlexhq/stainlex-status init --store ./page
```

That is a page on this machine alone. For a real one, name the page, the admin and a store, and pass the store's key on
from your environment, by name:

```sh
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" \
  -e STAINLEX_STATUS_S3_ENDPOINT -e STAINLEX_STATUS_S3_ACCESS_KEY_ID -e STAINLEX_STATUS_S3_SECRET_ACCESS_KEY \
  ghcr.io/stainlexhq/stainlex-status --format json init \
  --page status.example.com --admin status-admin.example.net --store s3://acme-status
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

Each component has an `id`, a `name` and a `status`. The examples below use the id `65osv1ztfn5c`. `Bearer` works in
place of `OAuth`.

The API has the calls and names of Statuspage's own, so a script for that needs a new address and key. Send JSON with
`Content-Type: application/json`.

### Look before you publish

`preview` takes what a new incident takes, and writes nothing. `html` in its answer is what readers would see:

```sh
curl -sS -X POST "$STATUS_API/incidents/preview" \
  -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' \
  -d '{"incident": {"name": "Some card payments are failing", "status": "investigating",
       "body": "We are looking into it.", "components": {"65osv1ztfn5c": "partial_outage"}}}'
```

### Open an incident

```sh
curl -sS -X POST "$STATUS_API/incidents" \
  -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: card-payments-2026-12-29' \
  -d '{"incident": {"name": "Some card payments are failing", "status": "investigating",
       "body": "We are looking into it.", "components": {"65osv1ztfn5c": "partial_outage"}}}'
```

It answers 201 with the incident. Keep its `id`. `shortlink` is its public address.

**Always send an `Idempotency-Key` with a call that writes.** It is any text of up to 255 characters. If you get no
answer, send the same call with the same key again: it is done once, and you get the first answer. Use a new key for each
new thing.

### Write updates, and resolve it

```sh
curl -sS -X PATCH "$STATUS_API/incidents/ie8t5zes5dch" \
  -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: card-payments-2026-12-29-found' \
  -d '{"incident": {"status": "identified", "body": "A provider is down. We are switching to another one."}}'
curl -sS -X PATCH "$STATUS_API/incidents/ie8t5zes5dch" \
  -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: card-payments-2026-12-29-over' \
  -d '{"incident": {"status": "resolved", "body": "Card payments work again."}}'
```

- `status` is `investigating`, `identified`, `monitoring` or `resolved`.
- Without `components`, they stay as they are. When the incident is resolved they go back to working, unless something
  else that is open says otherwise.
- Resolve an incident only when it is over. Ask when you do not know.

### Plan downtime

Planned downtime is an incident with a start and an end. Give both with their offset from UTC:

```sh
curl -sS -X POST "$STATUS_API/incidents" \
  -H "Authorization: OAuth $STATUS_KEY" -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: database-2027-01-10' \
  -d '{"incident": {"name": "Database upgrade", "body": "Payments stop for up to an hour.",
       "scheduled_for": "2027-01-10T22:00:00Z", "scheduled_until": "2027-01-10T23:00:00Z",
       "component_ids": ["65osv1ztfn5c"]}}'
```

- It starts and ends by itself. With `"scheduled_auto_in_progress": false` or `"scheduled_auto_completed": false` it does
  not, and somebody sends `"status": "in_progress"` or `"status": "completed"`.
- `body` is needed. Readers see it at once.
- To give it another end: `POST …/incidents/<id>/extend` with `{"incident": {"scheduled_until": "…"}}`.
- To cancel it: `POST …/incidents/<id>/cancel`. A `body` that you send becomes the last update.

### Every call

All are under `/v1/pages/<page id>`. A key with **Read** can make the `GET` calls and `preview`.

| Call | Does |
|---|---|
| `GET /components`, `GET /components/<id>` | reads components; a group is in the list too, with `"group": true` |
| `POST /components`, `PATCH /components/<id>` | adds or changes one: `{"component": {"name": …, "status": …}}` |
| `DELETE /components/<id>` | takes one off the page for good; past incidents still name it |
| `GET`, `POST /component-groups`, `PATCH`, `DELETE /component-groups/<id>` | the groups: `{"component_group": {"name": …, "components": [ids]}}` |
| `GET /incidents` | incidents and downtime, the newest first; `?q=` searches |
| `GET /incidents/unresolved`, `/scheduled`, `/upcoming`, `/active_maintenance` | lists by state |
| `POST /incidents`, `GET`, `PATCH`, `DELETE /incidents/<id>` | an incident or downtime |
| `POST /incidents/preview` | what a new incident would look like |
| `POST /incidents/<id>/cancel`, `POST /incidents/<id>/extend` | planned downtime |
| `PATCH /incidents/<id>/incident_updates/<update id>` | corrects an update: `{"incident_update": {"body": …}}` |

- The status of a component is `operational`, `degraded_performance`, `partial_outage`, `major_outage` or
  `under_maintenance`. Setting it on the component changes the page without an incident, and it stays until somebody sets it
  back. To tell readers what is going on, open an incident.
- Lists give 100 entries at most. `page` and `per_page` go through them; for `GET /incidents` the second is `limit`.
- An incident that is over can be added to the history: `"backfilled": true`, with `started_at` and `resolved_at`.
- **Correct a mistake with a new update.** `DELETE` takes an incident out of the page, the feeds and the history. Do that
  only when your user says so.
- `deliver_notifications` is kept and does nothing yet, because no email goes to readers. Do not tell your user that
  readers got one.
- Keys of Statuspage that this page has no use for, such as those for postmortems and tweets, are in the answers as `null`,
  `false` or empty.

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

If the admin does not answer at all, the page is still there for readers. Tell your user at once, because nobody can
change the page until the admin is back.

## 5. What to write

- Say what readers notice, and not what broke inside: "Some card payments are failing", not "pod restarts in eu-west-1".
- One or two short sentences. Say what is affected, since when, and what still works.
- Say what you know. No guesses about the cause, and no promise of a time that nobody gave you.
- Name no customer, colleague, host name or internal system. Everything in `name` and `body` is public.
- Markdown works in `body`. HTML does not.

## 6. The commands on the host

They read the database, so they run on the server, in the folder of `compose.yml`. Put `docker compose exec status` in
front.

| Command | Does |
|---|---|
| `stainlex status schema` | prints the JSON schema of `status.yml`; needs no server |
| `stainlex status publish --dry-run` | lists what a publish would change |
| `stainlex status preview --out <folder>` | writes the whole page to a folder, and publishes nothing |
| `stainlex status export` | prints everything as JSON, with the names and addresses of the team |
| `stainlex status sign-in-link` | for your user, not for you |

The server publishes every change by itself, so you need no command for that. Never delete the volume `status-state`: the
database is in it. Every flag is in the [CLI reference](../cli/commands/status.md).

## 7. The Status diagnostics

`docker compose logs status` shows them, and Home in the admin shows what is not working. A setting that is wrong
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
| `Status/ChangeRefused`, `Status/ChangeIdReused`, `Status/EditedMeanwhile`, `Status/TargetMissing` | A change was not saved. Over the API you get their message as a 404, 422 or 429, without the code. |

## 8. The whole loop, in order

1. Read `summary.json`: is there an open incident about this already? Then update that one.
2. Read `components`, and pick the ones that readers would notice.
3. `preview`, and show your user.
4. `POST /incidents` with an `Idempotency-Key`. Give your user the `shortlink`.
5. An update whenever you know something new. Then `resolved`, when somebody confirms that it is over.
