---
title: F50 status page design appendix (v1) — tables, configuration, commands, routes, files, documents
version: 1
status: approved by the user 2026-12-29
---

# F50 status page design appendix

The canonical shapes of the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the self-hosted
replacement for Atlassian Statuspage in stainlex, an open-source SDK generator with an API monitor. The design ([part
1](f50-status-page-design-v1.md), [part 2](f50-status-page-design-2-v1.md), [part 3](f50-status-page-design-3-v1.md))
says why; this page and [appendix 2](f50-status-page-design-appendix-2-v1.md) (§G the monitor, §H codes, §I states, §J
releases, §K sources, §L names) say what, once. A later task may correct a shape only here.

## A. Tables

One schema for SQLite and D1. Times are whole milliseconds since 1970, UTC. Ids are 12 characters, lower-case letters
and digits, as Statuspage's, so imported ids fit. Columns ending in `Json` hold JSON. The statements below were run on
`node:sqlite` (SQLite 3.53.4) on 2026-12-28, with every deletion the clean-up makes; on D1 they are UNCONFIRMED until
the spike before release R2. The hub's tables, screens, API and commands are on [its own page, H3](f50-status-page-design-hub-v1.md) (approved 2026-12-30).

```sql
CREATE TABLE schemaStep (version INTEGER PRIMARY KEY, appliedAt INTEGER NOT NULL);
CREATE TABLE lease (id TEXT PRIMARY KEY, holder TEXT NOT NULL, expiresAt INTEGER NOT NULL, fileId TEXT); -- publish, feed, time, mail

CREATE TABLE page (
  id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 1, name TEXT NOT NULL, timeZone TEXT NOT NULL,
  settingsJson TEXT NOT NULL,            -- headline, description, links, colours, images, own CSS and HTML, switches, reminder hours
  suppressionKey TEXT NOT NULL           -- random; keys the hashes in subscriber and suppression
);
CREATE TABLE publication (
  pageId TEXT PRIMARY KEY REFERENCES page(id), publisherId TEXT NOT NULL, publishedRevision INTEGER NOT NULL,
  serial INTEGER NOT NULL DEFAULT 0, publishedAt INTEGER, passStartedAt INTEGER,
  takenInAt INTEGER,  -- the last time emergency/ was read and taken in; opens the clock's gate (§5.4)
  restoredAt INTEGER, -- set only by `status restore`; cleared when an owner has looked (§16.2)
  failingSince INTEGER, lastError TEXT, lastDrillAt INTEGER, publishedChangeMark TEXT, -- change.mark that publish.json names
  takenBackChangeMark TEXT, ownAfterRevision INTEGER, -- what a restore took back, and what is of the old copy (appendix 3 §F)
  behindSince INTEGER, strayFileCount INTEGER NOT NULL DEFAULT 0 -- an old copy since (§16.2); files not ours in emergency/
);

-- Every write a person, a key, the clock or the monitor makes to the page starts with one row here (design §4.2). It is
-- the audit log. Nothing refers to it, so old rows can be deleted. `mark` is random; publish.json names it, never the id.
CREATE TABLE change (
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, guard INTEGER NOT NULL, at INTEGER NOT NULL,
  actorKind TEXT NOT NULL CHECK (actorKind IN ('member','token','monitor','clock','emergency','import','host')),
  actorId TEXT, action TEXT NOT NULL, targetKind TEXT NOT NULL, targetId TEXT, detailJson TEXT NOT NULL, mark TEXT
);
CREATE INDEX changeByTime ON change (pageId, at); CREATE INDEX changeByMark ON change (mark) WHERE mark IS NOT NULL;

CREATE TABLE componentGroup (
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, name TEXT NOT NULL, description TEXT, position INTEGER NOT NULL,
  createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
);
CREATE TABLE component (
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, groupId TEXT REFERENCES componentGroup(id), name TEXT NOT NULL,
  description TEXT, position INTEGER NOT NULL, startDate TEXT, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL,
  ownStatus TEXT NOT NULL DEFAULT 'operational',      -- set by hand; the shown status is the open span below
  isUptimeShown INTEGER NOT NULL DEFAULT 1, isShownOnlyWhenDegraded INTEGER NOT NULL DEFAULT 0,
  isAutomatic INTEGER NOT NULL DEFAULT 0, isAutomaticTold INTEGER NOT NULL DEFAULT 0,
  confirmMs INTEGER NOT NULL DEFAULT 120000, clearMs INTEGER NOT NULL DEFAULT 300000, archivedAt INTEGER
);
CREATE TABLE componentCheck (
  componentId TEXT NOT NULL REFERENCES component(id), checkName TEXT NOT NULL, fixedStatus TEXT,
  PRIMARY KEY (componentId, checkName)
);
CREATE TABLE componentStatusSpan (
  id TEXT PRIMARY KEY, componentId TEXT NOT NULL REFERENCES component(id), status TEXT NOT NULL,
  startedAt INTEGER NOT NULL, endedAt INTEGER
);
CREATE UNIQUE INDEX openSpan ON componentStatusSpan (componentId) WHERE endedAt IS NULL;
CREATE INDEX spanByTime ON componentStatusSpan (componentId, startedAt);
CREATE TABLE componentClaim (            -- who claimed which status for a component, and when; the spans follow from it
  componentId TEXT NOT NULL REFERENCES component(id),
  claimedBy TEXT NOT NULL,               -- an incident's id, which stays when the incident is deleted; 'hand' for a status set by hand
  status TEXT NOT NULL, startedAt INTEGER NOT NULL, endedAt INTEGER,
  isImported INTEGER NOT NULL DEFAULT 0  -- claimed by an import itself; what was recorded here is not (step 4)
);
CREATE UNIQUE INDEX openClaim ON componentClaim (componentId, claimedBy) WHERE endedAt IS NULL;
CREATE INDEX claimByTime ON componentClaim (componentId, startedAt);
CREATE INDEX claimByMaker ON componentClaim (claimedBy);
CREATE TABLE componentDay (              -- an imported whole day; it wins over the spans of that day
  componentId TEXT NOT NULL REFERENCES component(id), day TEXT NOT NULL, majorSeconds INTEGER NOT NULL,
  partialSeconds INTEGER NOT NULL, isCorrected INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (componentId, day)
);

CREATE TABLE incident (                  -- incidents and planned downtime, as in Statuspage
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('incident','maintenance')),
  state TEXT NOT NULL, name TEXT NOT NULL, impact TEXT NOT NULL, impactOverride TEXT,
  origin TEXT NOT NULL CHECK (origin IN ('person','monitor','alert','emergency','import')),
  isAutomatic INTEGER NOT NULL DEFAULT 0, isBackfilled INTEGER NOT NULL DEFAULT 0,
  startedAt INTEGER NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL, publishedAt INTEGER,
  monitoringAt INTEGER, resolvedAt INTEGER, scheduledFor INTEGER, scheduledUntil INTEGER,
  stepsJson TEXT,                        -- maintenance: which of the steps of §8.2 are on, and which are done
  postmortemText TEXT, postmortemPublishedAt INTEGER, metadataJson TEXT,
  teamRemindersJson TEXT                 -- what the team was already told: { draft: [10,30], open: [3,6], suggestedAt }
);
CREATE INDEX incidentByState ON incident (pageId, kind, state);
CREATE INDEX incidentByStart ON incident (pageId, startedAt);
CREATE TABLE incidentComponent (         -- the status an open incident claims for a component (design §4.3)
  incidentId TEXT NOT NULL REFERENCES incident(id) ON DELETE CASCADE,
  componentId TEXT NOT NULL REFERENCES component(id), status TEXT NOT NULL, PRIMARY KEY (incidentId, componentId)
);
CREATE TABLE incidentUpdate (
  id TEXT PRIMARY KEY, incidentId TEXT NOT NULL REFERENCES incident(id) ON DELETE CASCADE, state TEXT NOT NULL, body TEXT NOT NULL,
  displayAt INTEGER NOT NULL, createdAt INTEGER NOT NULL, editedAt INTEGER, isPublic INTEGER NOT NULL DEFAULT 1,
  isTellingWanted INTEGER NOT NULL DEFAULT 1,                        -- whether its maker wants people told
  isTold INTEGER NOT NULL DEFAULT 0, componentsJson TEXT NOT NULL    -- [{ id, oldStatus, newStatus, isSaid }]
);
CREATE INDEX updateByIncident ON incidentUpdate (incidentId, displayAt);
CREATE TABLE template (
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, folder TEXT, name TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
  body TEXT NOT NULL, state TEXT NOT NULL, componentIdsJson TEXT NOT NULL, isTold INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE signal (                    -- what the checks say about a component (design §6.4)
  componentId TEXT PRIMARY KEY REFERENCES component(id), state TEXT NOT NULL, failingSince INTEGER, passingSince INTEGER,
  dismissedSince INTEGER,                -- the failingSince a person waved away; nothing opens for it again
  incidentId TEXT REFERENCES incident(id) ON DELETE SET NULL,
  automaticDay TEXT, automaticCount INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE feedSource (                -- the last good feed of each location (design §6.2); private, as the feed is
  store TEXT NOT NULL, location TEXT NOT NULL, writtenAt INTEGER NOT NULL, readAt INTEGER NOT NULL,
  feedJson TEXT NOT NULL, PRIMARY KEY (store, location)
);
CREATE TABLE emergencyEntry (            -- one row per file seen in emergency/; a conflict stays until a person decides
  id TEXT PRIMARY KEY, state TEXT NOT NULL CHECK (state IN ('takenIn','conflict','decided')), reason TEXT,
  documentJson TEXT NOT NULL, seenAt INTEGER NOT NULL, isTellingDecided INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE member (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, role TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')),
  createdAt INTEGER NOT NULL, lastSignInAt INTEGER, disabledAt INTEGER
);
CREATE UNIQUE INDEX memberByEmail ON member (email) WHERE email IS NOT NULL;
CREATE TABLE memberIdentity (            -- issuer and subject; never an email address
  issuer TEXT NOT NULL, subject TEXT NOT NULL, memberId TEXT NOT NULL REFERENCES member(id), PRIMARY KEY (issuer, subject)
);
CREATE TABLE session (
  tokenHash TEXT PRIMARY KEY, memberId TEXT NOT NULL REFERENCES member(id), method TEXT NOT NULL, createdAt INTEGER NOT NULL,
  freshAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL, formToken TEXT NOT NULL
);
CREATE TABLE signInAttempt (             -- one row per started sign-in: provider state, or an email or host link
  tokenHash TEXT PRIMARY KEY, method TEXT NOT NULL, memberId TEXT, browserHash TEXT, codeVerifier TEXT, nonce TEXT,
  returnTo TEXT, expiresAt INTEGER NOT NULL, usedAt INTEGER
);
CREATE TABLE apiToken (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, tokenHash TEXT NOT NULL UNIQUE, scope TEXT NOT NULL CHECK (scope IN ('read','write','admin')),
  createdBy TEXT NOT NULL, createdAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL, lastUsedAt INTEGER, revokedAt INTEGER
);

CREATE TABLE subscriber (
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, channel TEXT NOT NULL, address TEXT NOT NULL, addressHash TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('unconfirmed','active','quarantined','held')), isWholePage INTEGER NOT NULL,
  linkToken TEXT NOT NULL UNIQUE,        -- the random part of the leave and manage links
  createdAt INTEGER NOT NULL, confirmedAt INTEGER, consentJson TEXT NOT NULL, quarantinedAt INTEGER
);
CREATE UNIQUE INDEX subscriberByAddress ON subscriber (pageId, channel, addressHash);
CREATE TABLE subscriberComponent (
  subscriberId TEXT NOT NULL REFERENCES subscriber(id) ON DELETE CASCADE, componentId TEXT NOT NULL REFERENCES component(id),
  PRIMARY KEY (subscriberId, componentId)
);
CREATE TABLE suppression (
  addressHash TEXT PRIMARY KEY, at INTEGER NOT NULL, reason TEXT NOT NULL,
  recordedAt INTEGER                     -- when backupTo got its note of it; empty until then
);
CREATE INDEX unrecordedSuppression ON suppression (at) WHERE recordedAt IS NULL;
ALTER TABLE publication ADD COLUMN leavesMissingSince INTEGER; -- since a restore, until who left after the backup is out: no mail
CREATE TABLE notice (                    -- one thing to tell people. The subject has no key, so deleting it deletes its notices by hand
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL,
  subjectKind TEXT NOT NULL CHECK (subjectKind IN ('incident','component','subscriber')), subjectId TEXT NOT NULL,
  kind TEXT NOT NULL,                    -- update, reminder, postmortem | statusChange | confirm, manage, welcomeTest
  occasion TEXT NOT NULL,                -- the update's id; a reminder's own due time; the change's id
  isByPerson INTEGER NOT NULL, detailJson TEXT NOT NULL, createdAt INTEGER NOT NULL, fannedOutAt INTEGER,
  finishedAt INTEGER, countsJson TEXT, UNIQUE (subjectKind, subjectId, kind, occasion)
); CREATE INDEX openNotice ON notice (pageId) WHERE finishedAt IS NULL;
CREATE TABLE delivery (                  -- one person, one notice
  noticeId TEXT NOT NULL REFERENCES notice(id) ON DELETE CASCADE,
  subscriberId TEXT NOT NULL REFERENCES subscriber(id) ON DELETE CASCADE,
  state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, dueAt INTEGER NOT NULL, leaseUntil INTEGER, reason TEXT,
  newerNoticeId TEXT REFERENCES notice(id) ON DELETE SET NULL, PRIMARY KEY (noticeId, subscriberId)  -- the newer update they get instead
);
CREATE INDEX deliveryDue ON delivery (noticeId, newerNoticeId, dueAt) WHERE state IN ('waiting','sending'); CREATE INDEX deliveryByNewer ON delivery (newerNoticeId) WHERE newerNoticeId IS NOT NULL; CREATE INDEX deliveryBySubscriber ON delivery (subscriberId);
CREATE TABLE mailPause (channel TEXT PRIMARY KEY, since INTEGER NOT NULL, untilAt INTEGER NOT NULL, reason TEXT NOT NULL, isForAll INTEGER NOT NULL DEFAULT 1); CREATE TABLE mailTest (channel TEXT PRIMARY KEY, token TEXT, address TEXT, sender TEXT, sentAt INTEGER, passedSender TEXT, passedAt INTEGER);

CREATE TABLE importItem (                -- staging; deleted when an import ends, or after 7 days
  importId TEXT NOT NULL, kind TEXT NOT NULL, externalId TEXT NOT NULL, documentJson TEXT NOT NULL, state TEXT NOT NULL,
  readAt INTEGER NOT NULL, PRIMARY KEY (importId, kind, externalId)
);
CREATE TABLE importedRow (               -- what an import wrote, to tell an edit made here from an old import; no addresses
  kind TEXT NOT NULL, externalId TEXT NOT NULL, writtenHash TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (kind, externalId)
);
CREATE TABLE rateCount (bucket TEXT PRIMARY KEY, windowStart INTEGER NOT NULL, count INTEGER NOT NULL);
CREATE TABLE stoppedPart (               -- a part that does not work, so that the team hears of it once
  part TEXT PRIMARY KEY, stoppedAt INTEGER NOT NULL, isTold INTEGER NOT NULL DEFAULT 0,
  claimedAt INTEGER                      -- since when a server is telling the team; after two minutes another may
);
ALTER TABLE stoppedPart ADD COLUMN backAt INTEGER; -- it works again since then, and only the team has still to be told
```

`importedRow` also has `waitingQuestion` and `askedQuestion` (task 1806): the id of a subscriber who is to be asked or was, with the hash of the address in `writtenHash`. Of somebody whom only a note in the private store names, `externalId` is `note-` and the start of the hash.

`held` is an imported SMS, webhook, Slack or Teams subscriber waiting for the release that adds its channel. Limits, as
Statuspage's: an incident's name has 255 characters, an update 25,000.

`change.detailJson` is `{ revision, writtenTexts, replacedTexts }`: the page revision the change made (`null` outside the
page content), what its maker typed, and the old values the log must keep, each text as `{ name, text }`. Design §4.2
finds "the same incident changed" by it: a row with the same target and a later revision than the person saw.

`incident.teamRemindersJson` also holds (task 1754): `openSince`, from which the hours in `open` count, since an incident can
be opened again; and for downtime the planned times of which the team was told, `startToldFor`, `endHeldFor`, `endAskedFor`
and `waitingToldFor`, and the late steps it knows of, `missedTold`. Each part keeps the keys of the others.

`componentClaim` was added on 2026-12-29 (task 1725). A start or end time that is changed later needs to know what a
component would have shown without that incident, and the spans hold only the worst status of each moment.
`incidentUpdate.isTellingWanted` was added on 2026-12-29 (task 1761): it keeps the API's `deliver_notifications` for
Core; `isTold` says that people were told. `deliveryBySubscriber` was added on 2026-12-30 (task 1785): without it, each leave
reads every delivery. `openNotice` followed (1789). `notice.detailJson` of an update is `{ revision, componentIds }`, `countsJson` `{ sent: 2 }`, by a delivery's state; `consentJson` is `{ at, text, source }`, with `isOwn: true` when the person said it here themselves.

Three columns of the page's own tables are bookkeeping that no reader can see, so writing them needs no log row and moves
no revision (ruled 2026-12-29): `incident.teamRemindersJson`, `component.isAutomaticTold` and `incidentUpdate.isTold`. The
second is set in one logged change with `isAutomatic` (task 1796). `incident.stepsJson` has `telling` since then; without it, all is told.

## B. `status.yml`

Only what belongs to the host. A JSON schema validates it (`stainlex status schema`). Unknown keys are errors (P1). A
secret is only ever `{{env.NAME}}`; a literal one is `Status/LiteralSecret`. **A secret is read only by the part that
uses it:** a missing one switches that part off, and `--without-admin` reads `publishTo` and nothing else, even if the
rest of the file is wrong.

```yaml
publicUrl: https://status.example.com            # where readers go
adminUrl: https://status-admin.example.net       # another host, better another domain
subscriberUrl: https://status-mail.example.net   # optional; without it there is no email sign-up
publishTo: s3://acme-status                      # s3:// | gs:// | ./folder ; credentials below
backupTo: s3://acme-private/status               # optional, and missed on Home while it is empty
monitorHistory: s3://acme-monitor/history        # optional, repeatable list; the monitor's --history
heartbeatUrl: "{{env.STATUS_HEARTBEAT_URL}}"     # optional
trustedProxies: 1                                # init writes 1 for the proxy in its compose file; 0 without the key
signIn:                                          # any mix; at least the host command always works
  google: { domain: example.com, clientId: "…", clientSecret: "{{env.GOOGLE_CLIENT_SECRET}}" }
  github: { organisation: acme, team: on-call, clientId: "…", clientSecret: "{{env.GITHUB_CLIENT_SECRET}}", newMembers: editor }
  microsoft: { tenantId: "…", clientId: "…", clientSecret: "{{env.MICROSOFT_CLIENT_SECRET}}" }
  oidc: { name: Okta, issuer: https://acme.okta.com, clientId: "…", clientSecret: "{{env.OKTA_CLIENT_SECRET}}" }
  emailLink: true
email: { smtpUrl: "{{env.SMTP_URL}}", from: "Acme status <…>", replyTo: "…",
         perSecond: 10, perDay: 50000 }
teamAlerts: { slackWebhook: "{{env.STATUS_SLACK_WEBHOOK_URL}}", email: ["…"] }
```

Defaults: `email.perSecond` 10; `newMembers` `viewer`; ports 8080 and 8081 (`--admin-port`, `--subscriber-port`); the
database is `/state/status.sqlite` (`--state`). The smallest file that runs has `publicUrl`, `adminUrl` and `publishTo`;
`init` writes it.

**Credentials of the stores.** No key in the file: each store has one fixed set of variables, since the three should
have different owners.

| Store | Variables |
|---|---|
| `publishTo` | `STAINLEX_STATUS_S3_ENDPOINT`, `STAINLEX_STATUS_S3_ACCESS_KEY_ID`, `STAINLEX_STATUS_S3_SECRET_ACCESS_KEY` |
| `backupTo` | `STAINLEX_STATUS_BACKUP_S3_ENDPOINT`, `STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID`, `STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY` |
| `monitorHistory` | The monitor's own `STAINLEX_MONITOR_S3_ENDPOINT`, `STAINLEX_MONITOR_S3_ACCESS_KEY_ID`, `STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY`; here with a key that may only read |

- **Unset means the standard AWS credentials.** An endpoint is needed only for a store that is not Amazon's. A key pair
  counts with or without one; half a pair is `Status/SecretMissing`.
- **Each store has a region of its own** (2026-12-29): `STAINLEX_STATUS_S3_REGION`, `STAINLEX_STATUS_BACKUP_S3_REGION`,
  `STAINLEX_MONITOR_S3_REGION`; else `AWS_REGION`; else `auto` with an endpoint and `us-east-1` without one, from where the
  client follows a bucket to its own region. The monitor itself leaves an unset region to the SDK, as before.
- **`gs://` works only where Google's own credentials are present,** as on its virtual machines and Cloud Run. There is
  no key for it, so `--without-admin` does not work from a laptop. `init` and `doctor` warn and advise S3 or the R2
  store.
- **`publish --to <store>`** uses the `STAINLEX_STATUS_S3_*` set for the new store, given for that one command. The old
  pages are copied from the public address, which needs no key.
- `init` writes the three sets into `.env`, the first one filled in. `doctor` tests each store with its own.

## C. Commands

All take `--format pretty|json` and `--config <status.yml>`. Those marked **A** talk to the admin (`--admin <url>` or
`adminUrl`, key in `STAINLEX_STATUS_TOKEN`). **S** also work with `--without-admin`, and then take `--drill` and
`--store <address>` in place of a file. **H** run on the host, on the database file. Exit codes are the CLI's own: 0, 1
for a failed operation, 2 for wrong use.

| Command | | Does |
|---|---|---|
| `status init --page … --admin … --store …` | | Writes `status.yml`, `compose.yml`, `.env` and a monitor check for the page. Asks for the store's key only, then tests the store and the address |
| `status serve` | H | The admin: both ports and the four loops |
| `status doctor` | H, A | Checks everything of design §16.1 and says what to do. Exit 1 on an Error |
| `status sign-in-link --email <address> [--role]` | H | Prints a one-time link (design §9.5) |
| `status downtime add <title> --component … --start … --for …` | A S | Schedules downtime. `--message`, `--tell none`, `--start now` |
| `status downtime change\|start\|finish\|cancel <id>` | A S | `change` takes `--start`, `--for`, `--extend 30m` |
| `status incident open <title> --component name=status --message …` | A S | `--state`, `--tell none`, `--started-at`, `--backfill` |
| `status incident update\|resolve <id> --message …` | A S | An update, or the last one |
| `status incident list\|show`, `status draft list\|publish\|dismiss` | A | Reads, and acts on drafts |
| `status component list\|set <name> <status>` | A S | `set` is a change without an incident |
| `status hub list`, `status hub add <address>…`, `status hub remove <id>` | A | The status hub. `add` takes `--name`, `--group`, `--link-only`; `--dry-run` looks up and adds nothing |
| `status subscribers export\|delete\|import <csv>` | H | Core. The CSV's columns are in design §13 |
| `status import statuspage [--page <id>] [--dry-run] [--old-subscribers keep\|ask]` | H | Core. Key in `STATUSPAGE_API_KEY`. `--page` only when the account has several |
| `status publish [--to <store> [--allow-older]] [--plain]` | H S | A full publish, to another store if asked. `--plain` leaves the team's own CSS, header and footer out (D263); the texts stay in the database, so the next pass of a running server brings them back until they are cleared on the screen. With `--without-admin` it copies old pages from the public address, or, if that is down, warns how many the new store will lack |
| `status preview [--out <folder>]` | H, A | Writes the whole page to a folder and publishes nothing |
| `status backup`, `status restore <file>` | H | `restore` needs the server stopped |
| `status export` | H | Everything as JSON, the change log included; no secrets. `--without-subscribers` |
| `status schema` | | Prints the JSON schema of `status.yml` |

## D. Routes

**Admin screens** (port 8080, HTML). Role is the least one that may open it; a form posts to its own address. A screen's
scope is the session: no API key opens it.

**Limits,** the same names for every route. Over one: 429 with `Retry-After`.

| Limit | Is |
|---|---|
| `read` | 300 requests a minute for a session |
| `write` | 30 a minute for a session |
| `open` | 300 a minute for an IP address. The admin's own style, script and typefaces are not counted: they come from memory, and an office shares one address |
| `signIn` | 60 in 10 minutes for an IP address, which an office shares, and 5 an hour for an account from one address. A mailbox gets 20 sign-in links an hour at most |
| `signUp` | Design §10.1 |
| `api` | 60 a minute for a key, as Statuspage's |

Screens have `read` for a GET and `write` for a POST. A test compares the tables below with the routes the admin has (task
1775): each stands there with its method and whole address, and a planned one says "not built yet" until it is there.

| # | Screen | Address | Role | From |
|---|---|---|---|---|
| 1 | Home; its form says that an owner has looked at a restored page | `GET, POST /` | viewer; owner to post | Preview |
| 1 | Telling people of updates made without the admin | `POST /untold` | editor | Core |
| 2 | Report a problem | `GET, POST /incidents/new` | editor | Preview |
| 3 | Incidents, one incident, a draft | `GET /incidents`, `GET, POST /incidents/<id>` | viewer; editor to post | Preview |
| 4 | Add downtime | `GET, POST /downtime/new` | editor | Preview |
| 5 | Planned downtime, one downtime | `GET /downtime`, `GET, POST /downtime/<id>` | viewer; editor to post | Preview |
| 6 | Components, a component, a group | `GET, POST /components`, `GET, POST /components/<id>`, `GET, POST /components/groups/<id>` | viewer; editor to post | Preview |
| 7 | People and keys | `GET, POST /people` | owner | Preview |
| 7 | Own ways to sign in: each person their own | `GET, POST /me` | viewer | Preview |
| 8 | Look and settings, with preview | `GET, POST /settings` | owner | Preview |
| 9 | Change log, and deciding a conflict | `GET, POST /log` | viewer; editor to post | Preview |
| 10 | The test email | `GET, POST /subscribers/test` | owner | Core |
| 10 | Subscribers, the queue | `GET, POST /subscribers` | viewer; owner to post, and to see more than counts | Core |
| 11 | The import | `GET, POST /import` | owner | Core |
| 12 | Templates | `GET, POST /templates` | viewer; editor to post | Core |
| 13 | Status hub: the list, pasting addresses, the order, the title | `GET, POST /status-hub` | viewer; editor to post | Core |
| 13 | Status hub: one page of the list, its logo, its removal | `GET, POST /status-hub/<id>` | viewer; editor to post | Core |

**The other routes of the admin port**

| Route | Does | Role | Limit | Scope |
|---|---|---|---|---|
| `GET /assets/<hash>.<ext>`, `GET /favicon.ico` | The admin's own style and scripts, and the team's logos and icon out of the public store; nothing else is served from a file | none | `open` | none |
| `GET, POST /set-up` | The first screen; 404 once there is a page, but for the next steps at `?done=published` | owner | `read`, `write` | session |
| `GET /settings/preview/<key>` | A page as it would look, for the sandboxed frame of screen 8 | owner | `read` | session |
| `GET /sign-in`, `GET, POST /sign-in/<method>`, `GET /sign-in/<method>/return`, `GET, POST /sign-in/link/<token>` | Signing in; the last is the link of the host or of the email | none | `signIn` | none |
| `GET /signed-in` | Says to go back to the tab whose form waits, after a sign-in in a new one | viewer | `read` | session |
| `POST /sign-out` | Ends the session | viewer | `write` | session |
| `GET /api`, `GET /api/openapi.json` | The API's documentation (D264), and the OpenAPI document it is drawn from | viewer | `read` | session |
| `GET /healthz` | Whether a tick finished lately; no detail | none | `open` | none |

**Subscriber port** (8081). No role and no scope; a token in the address is the proof. A GET never changes anything. As built: appendix 2 §I.

| Route | Limit | From |
|---|---|---|
| `POST /subscribe`, `POST /manage` | `signUp` | Core |
| `GET, POST /confirm/<token>`, `GET, POST /leave/<token>`, `GET, POST /manage/<token>`, `GET /assets/<hash>.<ext>`, `GET /brand/<colour>.css`, `GET /healthz` | `open` | Core |

**API** (port 8080, `Authorization: OAuth <key>` as Statuspage, or `Bearer <key>`). `P` is `/v1/pages/{page_id}`. Bodies
and answers have Statuspage's names; `+` marks what it lacks. Every call has the limit `api`; the role is the key's scope:
`read`, `write` or `admin`, each holding the one before, never more than its maker's role, and none while a restore waits.

| Resource | Calls | Scope | From |
|---|---|---|---|
| Components, groups | `GET, POST P/components`, `GET, PATCH, PUT, DELETE P/components/{id}`, `GET, POST P/component-groups`, `GET, PATCH, PUT, DELETE P/component-groups/{id}` | read, write | Preview |
| Incidents, maintenances | `GET, POST P/incidents`, `GET, PATCH, PUT, DELETE P/incidents/{id}`, `PATCH, PUT P/incidents/{id}/incident_updates/{id}`; lists: `GET P/incidents/unresolved`, `GET P/incidents/scheduled`, `GET P/incidents/upcoming`, `GET P/incidents/active_maintenance` | read, write | Preview |
| Taking a postmortem back | `DELETE P/incidents/{id}/postmortem` | write | Core |
| + What theirs lacks | `GET P/drafts`, `POST P/drafts/{id}/publish`, `POST P/drafts/{id}/dismiss`, `POST P/incidents/{id}/cancel`, `POST P/incidents/{id}/extend` | read, write | Preview |
| + An incident as it would be, and for the CLI every file as it would be published; neither writes anything | `POST P/incidents/preview`, `GET P/preview` | read | Preview |
| + For the CLI: the findings of `status doctor` | `GET P/doctor` | admin | Preview |
| + Status hub; the look-up saves nothing, and calls the addresses it is given | `GET, POST P/linked-pages`, `GET, PATCH, PUT, DELETE P/linked-pages/{id}`, `POST P/linked-pages/preview` | read, write | Preview |
| Subscribers | `GET, POST P/subscribers`, `GET P/subscribers/count`, `GET, PATCH, DELETE P/subscribers/{id}` | admin | Core |
| Page, templates, postmortems, uptime, metadata, the other subscriber calls, + the log | Statuspage's | as theirs | R2 |
| `metrics`, + `alerts` | Statuspage's; ours | write | R3 |
| `page_access_*` | Statuspage's | admin | R5 |

Lists take `page` and `per_page` (`limit` where theirs does), 100 at most. `Idempotency-Key` + sets the change id. Too
many calls answers 429 with `Retry-After`. As built (task 1760, 2026-12-29): an address may end in `.json`, as those in their reference do. Bodies are JSON or
form-encoded, with names like `component[status]`, and `PUT` does what `PATCH` does. An error is `{ "message": … }`, as
their reference has it. A repeated `Idempotency-Key` does nothing twice and answers with what it made, as that is now; if that was deleted since, it answers 404 and says so. The same key for another call, or for another
person, answers 422. Since 0.5.1 `change.id` is a keyed hash of the key, since a script may take an address for one; a key that 0.5.0 kept as it was sent is still known.

As built, for incidents, downtime, drafts and the previews: [appendix 3 §D](f50-status-page-design-appendix-3-v1.md).

## E. Public files

Moved to [appendix 3](f50-status-page-design-appendix-3-v1.md), because this page had grown too long.

## F. Documents

Moved to [appendix 3](f50-status-page-design-appendix-3-v1.md).
