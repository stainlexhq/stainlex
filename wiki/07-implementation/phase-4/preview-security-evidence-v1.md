---
title: F50 security evidence for Preview (v1) — what the status page protects, and the test for each promise
version: 1
status: draft 2026-12-30, corrected 2027-01-01 for what 0.6 has; not reviewed by a person
milestone: M24
---

# F50 security evidence for Preview

**No person has reviewed this yet.** Agents wrote the code, the tests and this page. The page is for the person who
reviews it (gate G3, [D260][dl]). Since 2026-12-30 that review follows the release and does not hold it back ([D270][dl]).
The guides tell users that it is still open. You need to know nothing of the product. A test shows that one attack fails in one
way. It does not show that no other way exists. That is your part.

The page was written for 0.5. Version 0.6 added subscribers, email and the import from Statuspage. Their borders and tests are here now,
but §7 does not yet show that those tests can fail (§8). The release after 0.6.0 also imports from Instatus. Where this page says what
that import does, it says so by name.

## 1. What it is

**The stainlex status page** ([F50][f50]) is a page where a company tells its customers what works, what is broken and
when work is planned, like Atlassian Statuspage. The company runs it itself. It is part of stainlex, an open-source SDK
generator with an API monitor. It has two halves:

| Half | What it is | Who can reach it |
|---|---|---|
| **The public page** | Finished files in an object store (S3 and others, or a folder), behind a CDN: HTML, feeds, JSON. No code runs when somebody reads it | Everybody |
| **The admin** | A small server with a SQLite file. Screens to report a problem, an API for scripts, and a job each minute that writes the public files | The team, but its address is on the internet, so everybody can knock |

With `subscriberUrl` set, the same server also answers on a **second port for subscribers**, at a host of its own: sign up, confirm, change,
leave. It must be public. No route of the admin is on it.

The admin writes to the store, and takes back only the files in `emergency/` and what a restore needs. Whoever reads the page never talks
to the server. Whoever signs up for emails does, at the second port.

## 2. What it protects, and against whom

| Worth protecting | Why |
|---|---|
| Who may write on the page | A false "we were hacked" on the real page does harm at once |
| What is not public yet | Drafts, private notes, who is on the team, which checks and hosts the monitor watches |
| Sessions, sign-in links, API keys, the keys of the stores | Each opens one of the two above |
| The addresses of subscribers, and that nobody is flooded with our mail | They are other people's data, and the team answers for them |
| The page staying readable | It matters most while everything else is down |

| Against | They have |
|---|---|
| A stranger | The addresses of the page, the admin and the second port, and any number of requests |
| Another website | A visitor who is signed in to the admin |
| Somebody who writes text that we show | A name at a sign-in provider, the monitor's data, an API key |
| A member | A role, and the wish for a higher one |
| Somebody with the page's store key | They can write the public files, and read `emergency/` |

**Not defended:** whoever controls the host, the database file or a backup; an owner who means harm; a sign-in provider
that lies about its own people; a CDN that changes the files.

## 3. The borders

```text
reader ── CDN ── public store ◄── writes ── admin server ── SQLite file
subscriber ── HTTPS proxy ──► second port of the same server
                                              ▲   ▲   │
team's browser ── HTTPS proxy ────────────────┘   │   ├──► sign-in providers, SMTP, Slack, heartbeat (status.yml)
script with an API key ───────────────────────────┘   ├──► the monitor's history (read only)
                                                      └──► Statuspage or Instatus, the public page there, images of it, and listed status pages (an owner names them)
person on the host: `status sign-in-link`, `status restore` ──► SQLite file
admin, once an hour ──► private store: backups of the SQLite file
any laptop with the store's key: `--without-admin` ──► public store, first as a file in `emergency/`
```

Where to look, in the order in which a request passes. `V` is `packages/status-server/src/services`, `S` is
`packages/status/src/services`, `N` is `packages/status-runners/src/services`.

| Border | File |
|---|---|
| From the network to a web request | `N/node-http-server.service.ts` |
| Every request takes the same way, and no route can leave out a step | `V/request-handler.service.ts` |
| Who asks: session, key, forged requests, limits | `V/access-guard.service.ts` and the four services it calls |
| The table of all routes, each with role, limit and scope | `V/route-table.service.ts`; as the design has it: [appendix §D][a1] |
| From text to HTML: one function, which escapes | `S/safe-html.function.ts`; two more files may pass it by: Markdown and the team's own HTML |
| Writing without the admin: a list of the fields that a public file may have | `packages/status/src/schemas/emergency-file.schema.ts`, `S/emergency-publish.service.ts` |
| From the database to public files: lists of what may go out | `S/site-rows.service.ts`, `S/site-model-mapper.service.ts` |
| The second port: its routes, and who may post to them | `packages/status-server/src/subscriber-port.module.ts`, `V/subscriber-routes.service.ts`, `V/subscriber-guard.service.ts`, `V/sign-up-limit.service.ts` |
| Calls to an address that somebody typed or an import brought | `N/node-guarded-fetch.service.ts` |
| Ways to sign in | `V/openid-connect.sign-in-method.ts`, `V/github.sign-in-method.ts`, `V/email-link.service.ts`, `V/sign-in-link.service.ts`; whose account it is: `V/member-match.service.ts` |

## 4. Start it in five minutes

You need Node.js 24.15 or newer and pnpm 11, not Docker. The build comes first and takes longer.

```sh
pnpm install && pnpm build
mkdir ../try && cd ../try
node ../stainlex/apps/cli/dist/main.js status init --store ./page
node ../stainlex/apps/cli/dist/main.js status serve --state ./status.sqlite --admin-port 8480
```

In a second terminal, in the same folder:

```sh
node ../stainlex/apps/cli/dist/main.js status sign-in-link --email you@example.com --state ./status.sqlite
```

Open the link, name the page and publish it. The public files are in `./page`; `python -m http.server 8490 -d page`
shows them at `http://localhost:8490`. More people and API keys: the screen "People and keys". A viewer and an editor
get in with the same command and `--role`.

`init` writes `trustedProxies: 1`, for the proxy of its `compose.yml`. This try has no proxy, so set it to 0, or the
limits believe any `X-Forwarded-For` you send.

The tests of this page:

```sh
npx vitest run --project unit packages/status packages/status-server packages/status-runners
npx vitest run --project e2e test/e2e/f50-security.e2e.spec.ts test/e2e/status-custom-html.e2e.spec.ts
```

The second line needs Chrome or Edge.

## 5. Four tests that look at everything

They take their list from the product itself: the route table, the tables of the database, the files that were
published. So a new route, column, file or log line is in them, and nobody has to remember it.

| Test | What it does |
|---|---|
| `V/route-walk.spec.ts` | Sends a request to every counted route and to the admin's own files as 16 callers (nobody, each role now and an hour after the sign-in, a person who was switched off, keys of each scope, keys that are over) and from 6 places (our page, a link, a picture, a neighbouring host, a hidden origin, an old browser), with the right, a wrong and no form token. The real guard, handler and database answer; only the work behind the route is replaced |
| the same file, `has every route of the design …` | Reads the tables of [appendix §D][a1] and compares method, path, role, limit and scope. A route that is only in one of the two fails |
| `test/e2e/f50-security.e2e.spec.ts`, in a browser | Makes every text in the database hostile, publishes, and opens every public page and every admin screen in Chrome. Then sends every form of those screens with hostile text |
| the same file, `finds no private string …` | Marks every private value of a full database, and looks for the marks in every published file, and in the log lines of a server whose routes, stores and calls to outside fail |

A new text column is hostile, and a new column is private, until somebody writes an exception into
`packages/status/src/test-support/hostile-rows.spec-support.ts` or `full-database.spec-support.ts`. **Read those
exceptions.**

## 6. Each threat and its tests

The threats are the table of [design part 3 §15][d3]. "Off" says whether we took the protection out of the code and saw
the test fail (§7).

| Threat | Tests | Off |
|---|---|---|
| **A forged request from another site** | `V/route-walk.spec.ts`: `calls every route as every role, with no session and from another origin`, `changes nothing with a GET, and opens every screen with a policy that runs no script of a page`, `goes by adminUrl, and not by the host that a request names`. `V/request-forgery-guard.service.spec.ts`: `refuses a post from another origin`, `refuses a post that the browser says comes from elsewhere, and takes one from an older browser`, `refuses a post without the form token`, `refuses to start a session for another site`. The page `/api` is the only one whose script may call the server, and only its own host, without the session: `V/api-screen.service.spec.ts`: `allows calls to our own host on this page alone`, `sends nothing but reading calls from the document, without the session` | yes |
| **A stolen session** | `V/session.service.spec.ts`: `stores only the hash of a session`, `gives the browser a cookie that no script and no other host can read`, `changes the session at sign-in`, `ends a session after seven days, however much it is used`, `ends a session at once when an owner says so`, `takes no session that a stranger made up beforehand` | yes, for the first four |
| **Private text in an emergency file** | `S/emergency-publish.service.spec.ts`: `refuses a private field by name with EmergencyFieldRefused`, `writes nothing public in a drill`. The file is a public object from the moment it is written, and its schema is a list of what may be in it | yes |
| **Script in incident text, names or imported data** | `test/e2e/f50-security.e2e.spec.ts`: `shows hostile text as text on the page, in the admin and in feeds`, `gives hostile text back as text from every form of the admin`, `shows the text of a file that a stranger planted in emergency/ as text`, `serves no script the policy does not allow`. `S/incident-markdown.service.spec.ts`: `draws raw HTML in Markdown as text`, `keeps only https, http and mailto links`. `S/front-page.service.spec.ts`: `escapes hostile names everywhere`, `draws only links that open a page or an email`. `S/feed-document.service.spec.ts`: `shows hostile text as text in a reader`. Of an import: `V/import-incident.service.spec.ts`: `keeps paragraphs and links, and writes a script as text`; `V/import-preview-content.service.spec.ts`: `draws the names from Statuspage as text`. Of Instatus, only what a reader sees there comes over: `V/visible-html.function.spec.ts`: `leaves out what no reader sees: %s`; `V/instatus-source-reader.service.spec.ts`: `stages nothing that readers do not see, of no text` | yes, but for the import |
| **The team's own HTML** (scripts come later, R4) | `S/custom-html.service.spec.ts`: `refuses a script, an event attribute and a javascript address, and names the place`, `refuses a frame and a form`. `test/e2e/status-custom-html.e2e.spec.ts`: `runs no script even when a refused text is written to the database`. `V/settings-custom-text.spec.ts`: `never draws the own HTML inside the admin`, `lets only an owner change it`. `V/settings-screen.spec.ts`: `shows the preview in a frame that cannot reach the admin`. `S/status-config.service.spec.ts`: `refuses a page and an admin on one host with HostsNotSeparate` | yes, for the first, the preview and the hosts |
| **Guessing and flooding** | `V/route-walk.spec.ts`: `counts every route, and answers 429 over its limit`. `V/rate-limit.service.spec.ts`: `answers 429 with Retry-After over the limit`, `holds over a restart and over two servers`, `limits the tries for an account without locking its owner out`. `V/request-handler.service.spec.ts`: `refuses a body over 256 KB before reading it all`, `ends a request that takes too long`. `V/settings-screen.spec.ts`: `takes a body with images only from somebody who is signed in, and never more than three of them`. `V/email-link.sign-in-method.spec.ts`: `stops a flood of one mailbox from many places, and tells the host once`, `answers the same for a known and an unknown address` | yes, for the limits and the size |
| **A made-up client address** | `V/client-address.function.spec.ts`: `believes X-Forwarded-For for the trusted number of proxies only`, `does not believe an entry that is no address`. `packages/core/src/services/status-init.service.spec.ts`: `writes one trusted proxy`. `V/doctor.service.spec.ts`: `warns when a proxy is not trusted`, `warns when fewer addresses arrive than trustedProxies counts` | yes, for the first |
| **Reaching inside the network** | `test/e2e/f50-security.e2e.spec.ts`: `calls no address because a text names it`. No screen edits `status.yml`: the routes of appendix §D have none for it. `V/doctor.service.spec.ts`: `calls nobody but the page, the admin and the stores`. The import calls Statuspage and fetches images: `V/statuspage-client.service.spec.ts`: `calls no host but the one of the Statuspage API`; of Instatus, `V/instatus-source-reader.service.spec.ts`: `asks documented addresses only`; `V/import-image.service.spec.ts`: `fetches no image from a private address, nor after a redirect to one`. Images and listed pages go through `N/node-guarded-fetch.service.spec.ts`: `connects to the address it checked when the DNS answers differently the second time`, `checks each redirect again and stops at the fourth` | yes, for the first |
| **The monitor's feed is read by strangers** | `S/status-config.service.spec.ts`: `refuses a monitor history inside the public store`. `V/feed-part.service.spec.ts`: `only ever reads the store`. `test/e2e/f50-security.e2e.spec.ts`: `finds no private string in any published file or log line`. `V/doctor.service.spec.ts`: `finds a monitor feed that can be read without a key` | yes, but for the second |
| **A forgotten check** | `V/route-table.service.spec.ts`: `fails the build for a route with no role`, `fails the build for a route with no limit or scope`. `V/route-walk.spec.ts`: `has every route of the design with its role, limit and scope, and no other`, `answers no other method at any address`, `asks for a new sign-in before everything only an owner may change, but for the first set-up` | yes, for the walk; the first two compile a wrong route themselves |
| **A second account through another provider** | `V/member-match.service.spec.ts`: `makes no second person for a known email from a second provider`, `links nobody who got a method, or was disabled, in between`. `V/openid-connect.sign-in-method.spec.ts`: `believes no address of a Microsoft tenant here either`, `refuses a token with a wrong signature or none, or that is not for this sign-in`, `builds the return address from adminUrl, not from Host`. `V/own-account-screen.service.spec.ts`: `adds a second method only while signed in` | yes, for the first and for the token and the address |
| **A leaked store key** | `packages/status/src/test-support/publish-pass-cleaning.spec-support.ts`: `puts a foreign change back and reports ForeignFile`. That the key shows nothing private: `finds no private string in any published file or log line` | yes |
| **Files planted in `emergency/`** | `test/e2e/f50-security.e2e.spec.ts`: `shows the text of a file that a stranger planted in emergency/ as text`. `S/emergency-publish.service.spec.ts`: `leaves a file it cannot read, names it, and shows the others`. Taking them into the admin (task 1742): `packages/status-runners/src/services/node-sqlite.emergency-intake.spec.ts`: `takes nothing in that is about another page`, `does not read a file that is too large, and leaves the largest valid one enough room`, `lets a file that is dated far ahead stop nobody`, `never emails for a file taken in`. Showing them to the team and deciding on `/log`: `V/route-walk.spec.ts`: `shows the text of a file planted in emergency/ on the change log as text, and lets no reader decide`; `V/conflict-screen.service.spec.ts`: `shows a conflict until a person adds or discards it`, `lets a reader look and not decide` | yes, for the first |
| **Somebody with the disk or a backup** | §7.1. `V/where-parts-meet.spec.ts`: `gives whoever steals a backup no session, no link and no key that opens something`, `opens nothing for a session or a sign-in link from before a restore`. `S/status-config.service.spec.ts`: `refuses a backup inside the public store`. `N/backup-store.spec.ts`: `lets nobody else read a backup in a folder` (not on Windows). `V/api-key.service.spec.ts`: `shows a key once and stores its hash`. `V/sign-in-link.service.spec.ts`: `keeps the token and the address out of the database and the log`. `apps/cli/src/services/cli-program.status-export.spec.ts`: `exports every table but holds no secret or hash` | yes, but for the folder, the link and the export |
| **Somebody signs a stranger up, or asks who is on the list** | `V/sign-up-limit.service.spec.ts`: `sends one confirmation in ten minutes and three a day`, `stops an IP address after ten in an hour`, `pauses sign-up after 500 confirmations an hour and tells the team`, `takes half of what the provider sends in a day (%j), and tells the team once`, `counts the mails to one mailbox whatever its tag is, and keeps the address as it was typed`. `V/confirm-page.service.spec.ts`: `confirms by the button, never by a GET`. `V/subscriber-routes.service.spec.ts`: `says check your mail for a known and an unknown address`, `serves no sign-in and no admin route on this port`, `takes a sign-up only from the page itself` | no |
| **A subscriber's address gets out** | `V/subscriber-screen.service.spec.ts`: `shows an editor and a viewer counts only`, `asks for a fresh sign-in before an export`, `logs the id and never the address`. `V/subscriber-routes.service.spec.ts`: `puts no address in a log line, a page or an address`. `V/manage-page.service.spec.ts`: `gives access to one subscription only, and sends the unconfirmed to their button`. `V/leave.service.spec.ts`: `deletes the row and keeps only a keyed hash` | no |
| **The key of Statuspage or Instatus** | `V/import-screen.service.spec.ts`: `keeps the key nowhere: not in the database, the log, an address or a screen`, `opens for nobody but an owner`. `V/instatus-public-component.service.spec.ts`: `asks for the list before and after the components, without the key`. `test/e2e/f50-instatus.e2e.spec.ts`, which looks for the key in every file and log line: `moves a page by the screens, up to the day of the switch and after it`, `does the same by the command` | no |
| **Dependencies** | `test/e2e/f50-security.e2e.spec.ts`: `takes one exact version of each package it brings, at least seven days old` | no |

More on signing in, which has no row of its own in the design:

| Promise | Test | Off |
|---|---|---|
| A sign-in begun by a stranger cannot be finished in your browser | `V/sign-in-attempt.service.spec.ts` | yes |
| The link of the host works once and for 15 minutes | `V/sign-in-link.service.spec.ts`: `works once and for 15 minutes` | yes |
| The link by email works only in the browser that asked | `V/email-link.sign-in-method.spec.ts`: `works only in the browser that asked` | yes |
| A sign-in never leads on to another site | `V/return-path.function.spec.ts`: `leaves no address that a browser reads as another host` | yes |
| There is always an owner | `V/people-screen.service.spec.ts`: `never removes the last owner` | yes |
| No secret in `status.yml` | `S/status-config.service.spec.ts`: `refuses a literal secret` | yes |
| Nobody comes back through a restore: until an owner has confirmed the page, no API key works and only owners sign in | `V/where-parts-meet.spec.ts`: `keeps every key shut after a restore until an owner has looked, and says why`, `lets only owners in after a restore until one has looked, and tells everybody else`. `V/home-restored.service.spec.ts`: `shows the people and the keys as the backup has them, each with the way to end it`. `apps/cli/src/services/cli-program.status-admin-silent.spec.ts`: `says why no key works after a restore, and what does` | yes, for the first two |
| An API key never does more than the role of who made it | `V/where-parts-meet.spec.ts`: `never lets a key do more than the role of who made it`. `V/people-screen.service.spec.ts`: `offers to end the keys that can do more than a lower role, ticked` | yes |
| No setting of `status.yml` in an error text | `S/status-config.service.spec.ts`: `repeats no value of a setting, whichever a secret was typed into by mistake`. `apps/cli/src/services/cli-program.status-doctor.spec.ts`: `prints no secret, whatever is wrong` | yes, for the first |
| No text of an unknown error in the log | `V/describe-failure.function.spec.ts`: `never repeats the text of an error, even one that looks like a place` | no |
| The key of the command line stays in its header | `apps/cli/src/services/cli-program.status-admin-silent.spec.ts`: `never shows the key, and says what is wrong with it`, `sends no change to what is not the admin`, `warns on stderr that the key can be read on the way to another computer over http` | yes, for the first |
| `GET P/doctor` only for an owner's key | `V/api-doctor.service.spec.ts`: `gives the findings to an owner's key, and to no other` | yes |
| Drafts, notes and names stay out of `GET P/preview`, which a `read` key may call | `V/where-parts-meet.spec.ts`: `gives no draft, no note and no name of a person through the preview of the API`, `gives a private note of a public incident to no key`, `gives a draft to a key only as a draft, and to nobody at the address of an incident` | yes, for the first two |
| Old rows go: ended sessions, used links, counts of addresses | `packages/status/src/test-support/status-retention-contract.spec-support.ts`: `deletes one of every kind of old row with all its neighbours present` | no |
| No address of a person in the log | `S/log-line.function.spec.ts`: `takes an address out of every value and keeps the rest` | yes |

## 7. Tests that were checked themselves

A test that cannot fail proves nothing. On 2026-12-29 and 30 we switched off one protection at a time and ran
its test.

All of these tests failed, each on its own:

| Switched off | Tests that failed |
|---|---|
| The comparison of roles, of key scopes, of the age of the sign-in; the check of the origin, of the form token, of hidden reads; the look at a person who was switched off, and at a key that is over | `calls every route as every role …`, once for each of the eight |
| The count for a session, for a key, for an address | `counts every route, and answers 429 over its limit`, once for each |
| One route taken out of the table; a GET that writes; a policy with `unsafe-inline` | The other tests of `V/route-walk.spec.ts` |
| Escaping, the check of links, HTML in Markdown | `shows hostile text as text …` in the browser, and the test beside each file |
| The policy of the page, that of the admin, a page with a `style` attribute | `serves no script the policy does not allow` |
| The filter for private updates; the rule that a log line has the kind of an error and not its text | `finds no private string …` |
| No call to an address in a text: one was added | `calls no address because a text names it` |
| `Origin`, `Sec-Fetch-Site`, form token; hash, `HttpOnly`, end and change of the session; the limit; the size of a body; the count of proxies; the match by email; nonce and return address; browser and single use of links; the path after a sign-in; the hash of a key; the last owner; the sandbox of the preview; tags in the own HTML; one host for both; the history in the public store; a secret in `status.yml`; an address in the log | The test beside each file, as §6 names it |

| Forgetting sessions at a restore; the refusal of keys and of everybody but owners until a restored page is confirmed; the limit of a key by its maker's role, and the end of the keys beyond a lower one; the hash of a session, seen from a stolen backup; private updates and notes in the API; the end of a key; `connect-src` on `/api` alone; the scope of `GET P/doctor`; the fields of an emergency file; a drill that writes; the key in an answer; the backup in the public store; a password in an address of `status.yml`; the open feed; the report of foreign files; escaping, seen from a planted file | The test that §6 names for each |

**A "no" in the column "Off" is work for you or for us:** those tests were seen to pass, not seen to fail for this page.

### 7.1 A stolen backup

A backup is a copy of the whole database. It may go to a private bucket with a key of its own, or to a folder that only
the server's user can read. It is refused inside the public store. Stainlex does not encrypt it: that is the bucket's work,
and the [guide](../../../docs/cli/guides/status-page-care.md) says to switch it on.

| A thief gets | A thief does not get |
|---|---|
| Names and email addresses of the team, and who did what | A session, a sign-in link or an API key that works: only SHA-256 hashes of random secrets of 256 bits |
| Drafts, private notes, the change log | The keys of the stores, SMTP, Slack and the providers: they are in `.env`, never in the database |
| The monitor's last news: checks and host names | A way to change the page |
| The addresses of the subscribers, what they chose, and the links by which each can see, change or end their own emails | |

Two more copies hold the same and stay on the server's disk until you delete them: `*.before-restore-*`, the database that
a restore replaced, and `*.schema-*`, from before an upgrade.

## 8. Open

| What | Task | What it means for you |
|---|---|---|
| A person's review of subscribers, email to them, the import and the calls to listed status pages. All are in 0.6, but for the import from Instatus, which comes after it | 1813 | Their tests are in §6 and in the [proof of Core](core-proof-v1.md). §7 has none of their protections |

## 9. Known and accepted

- **A leaked store key can change the page,** and we promise no time by which that ends. It gives no access to the admin. Once a
  minute the admin compares the store with the list in `publish.json`, and puts back what differs. That list is in the same store, so
  this does not find every change, and whoever has the key can hinder publishing. **When files were put back, the log and the team's
  alerts usually say so,** at most once an hour while it goes on. After a leak give the store a new key first, and then look at the page.
- **A valid file in `emergency/` is taken in without a question,** whoever wrote it with the key. The log and the team's alerts say so
  each time. Its text stays in the database, also after the key was replaced, until the team takes it back by hand.
- **An owner who was removed after the backup is an owner again** in a restored page, and can sign in and confirm it. Whoever
  restores should sign in first, with the link of the host, and look at the list of people on Home before pressing.
- **Files in `emergency/` are public until the admin takes them in** (task 1742), also when the incident was corrected or
  deleted meanwhile. The page of `status incident open` says so.
- **After a restore the public store is believed** for what the backup lacks: incidents, components and, when the page went on without the backup, settings.
  Who had the store's key then gets their text into the database, where it stays after the key was replaced. So replace a
  leaked key first, and look at the page before the restore.
- **`GET P/doctor` writes.** Each call puts a small test file into the page's store and the backups' store and deletes it
  again. It needs a key of scope `admin`, which only an owner makes.
- **A `read` key sees drafts,** at `GET P/drafts`, as a reader does in the admin. Treat it as a secret.
- **What the store says about you:** `publish.json` and `drill.json` name the version of stainlex, and `drill.json` when
  somebody last rehearsed. Files in `emergency/` name ids and the text for readers, and no person and no computer.
- **An API key may go over plain `http`** to an address on your own network. The command warns once on stderr.
- **Nobody's access ends by itself when they leave the company.** A session lasts up to 7 days, and whoever can still sign in gets a new one.
  An API key works until the day chosen for it, at most 365 days after it was made. Both end when an owner switches the person off; for
  the keys see below. Dangerous changes ask for a sign-in of the last hour. Deleting an incident or a component asks for it too, but inside the screen, not in the route table.
- **Two changes of an owner ask for no recent sign-in:** the first set-up, when there is no page yet, and "I have looked"
  after a restore, which signed everybody out.
- **A key outlives its maker's access** when an owner switches the person off and unticks "end their keys". It then does
  no more than the role the person had.
- **An owner's own CSS and HTML can make the page lie or unreadable.** It cannot run a script: the text is refused when it
  is saved, and the page's policy stops it if the check fails. The change is in the log.
- **The policy of the public page is in a tag,** because an object store sends no such header. A tag cannot forbid other
  sites to show the page in a frame. The page has no session. Once sign-up is on it has one form, for status updates by email. It posts to the
  second port, and nobody is on the list before they press the button that the email leads to.
- **Titles in the feeds are plain text,** as RSS and Atom say. A feed reader that draws them as HTML would draw what an
  editor typed.
- **The link of the host needs only the host.** Whoever can run the command can become an owner. All owners are told.
- **The form token, and the verifier and nonce of a sign-in under way, are in the database as they are.** With the file
  alone they open nothing, since the session's own secret is there as a hash only.
- **Behind a CDN the limits for an address need two settings:** `trustedProxies`, and in the proxy the addresses of the CDN. Without the second,
  everybody behind the CDN counts as one. `status doctor` warns, and the [guide](../../../docs/cli/guides/status-page-hosting.md) has the lines.
- **`GET /healthz` tells everybody how many addresses came in `X-Forwarded-For`,** and not which. `status doctor` needs it.
- **Who has left can still get a mail that asks whether they want to come back,** three in 24 hours at most for one mailbox, whatever stands
  behind a `+` in the address, because anybody can type their address into the form.
- **Limits count by window,** so up to twice the number can pass where two windows meet.
- **`GET /sign-in/<method>/return` starts a session.** It is a GET that changes something, as OAuth asks. It takes a
  one-time state that belongs to the browser that began.

## 10. What nobody has checked

- No person has read the code for security, and nobody has attacked a running server.
- Real providers: Google, Microsoft, Okta and GitHub were recorded or made up on this machine.
- A real proxy, CDN, S3, R2 or Cloud Storage, and their rights. The [drill](preview-drill-v1.md) (1778) used Caddy, Cloudflare and R2 on 2026-12-30, but attacked nothing, and one key reached all its buckets.
- The `execute` tool of the MCP servers that stainlex generates. It is another product, and has a review of its own (F31).
- The policy in Firefox and Safari. The browser tests use Chrome or Edge.
- Timing: whether the answer for a known address takes longer than for an unknown one.
- Load from many addresses at once.
- The code of the packages it brings. With an outside surface: `openid-client`, `nodemailer`, `micromark` with its GFM
  extension, `parse5` and `@csstools/css-tokenizer` (the last two read an owner's HTML and CSS; the design's table names
  only the first three). Versions are exact and at least seven days old when they
  are taken; only `ajv` has a range, which the lockfile and the shrinkwrap of a release fix.
- Real mail providers, and a real account at Statuspage or Instatus, for an attack. The tests use recorded accounts.
- The container image.
- Forms that stand on a screen only after a press, such as the question before a deletion, with hostile text. The browser
  test sends the forms that a screen shows when it opens.

## 11. Findings and signature

| # | Finding | Answer |
|---|---|---|
| | | |

Reviewed by: nobody yet. Commit: none. Date: none. The release does not wait for this (D270); each finding leads to a fix release.

[a1]: f50-status-page-design-appendix-v1.md
[d3]: f50-status-page-design-3-v1.md
[dl]: ../../06-decisions/decision-log-phase-4-f50-v1.md
[f50]: ../../02-spec/f50-status-page.md
