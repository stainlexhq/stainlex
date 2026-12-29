---
title: F50 security evidence for Preview (v1) — what the status page protects, and the test for each promise
version: 1
status: draft 2026-12-29, not reviewed by a person
milestone: M24
---

# F50 security evidence for Preview

**No person has reviewed this yet.** Agents wrote the code, the tests and this page. The page is for the person who
reviews it (gate G3, [D260][dl]): you need to know nothing of the product. A test shows that one attack fails in one
way. It does not show that no other way exists. That is your part.

## 1. What it is

**The stainlex status page** ([F50][f50]) is a page where a company tells its customers what works, what is broken and
when work is planned, like Atlassian Statuspage. The company runs it itself. It is part of stainlex, an open-source SDK
generator with an API monitor. It has two halves:

| Half | What it is | Who can reach it |
|---|---|---|
| **The public page** | Finished files in an object store (S3 and others, or a folder), behind a CDN: HTML, feeds, JSON. No code runs when somebody reads it | Everybody |
| **The admin** | A small server with a SQLite file. Screens to report a problem, an API for scripts, and a job each minute that writes the public files | The team, but its address is on the internet, so everybody can knock |

The admin writes to the store. Nothing goes the other way: a reader of the page never talks to the admin.

## 2. What it protects, and against whom

| Worth protecting | Why |
|---|---|
| Who may write on the page | A false "we were hacked" on the real page does harm at once |
| What is not public yet | Drafts, private notes, who is on the team, which checks and hosts the monitor watches |
| Sessions, sign-in links, API keys, the keys of the stores | Each opens one of the two above |
| The page staying readable | It matters most while everything else is down |

| Against | They have |
|---|---|
| A stranger | The two addresses, and any number of requests |
| Another website | A visitor who is signed in to the admin |
| Somebody who writes text that we show | A name at a sign-in provider, the monitor's data, an API key |
| A member | A role, and the wish for a higher one |
| Somebody with the page's store key | They can write the public files, and read `emergency/` |

**Not defended:** whoever controls the host, the database file or a backup; an owner who means harm; a sign-in provider
that lies about its own people; a CDN that changes the files.

## 3. The borders

```text
reader ── CDN ── public store ◄── writes ── admin server ── SQLite file
                                              ▲   ▲   │
team's browser ── HTTPS proxy ────────────────┘   │   ├──► sign-in providers, SMTP, Slack, heartbeat (status.yml)
script with an API key ───────────────────────────┘   └──► the monitor's history (read only)
person on the host: `status sign-in-link`, `status publish` ──► SQLite file, store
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
| From the database to public files: lists of what may go out | `S/site-rows.service.ts`, `S/site-model-mapper.service.ts` |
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
shows them at `http://localhost:8490`. More people and API keys: the screen "People and keys". A reader and an editor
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
| `V/route-walk.spec.ts` | Sends a request to every route as 16 callers (nobody, each role now and an hour after the sign-in, a person who was switched off, keys of each scope, keys that are over) and from 6 places (our page, a link, a picture, a neighbouring host, a hidden origin, an old browser), with the right, a wrong and no form token. The real guard, handler and database answer; only the work behind the route is replaced |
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
| **A forged request from another site** | `V/route-walk.spec.ts`: `calls every route as every role, with no session and from another origin`, `changes nothing with a GET, and opens every screen with a policy that runs no script of a page`, `goes by adminUrl, and not by the host that a request names`. `V/request-forgery-guard.service.spec.ts`: `refuses a post from another origin`, `refuses a post that the browser says comes from elsewhere, and takes one from an older browser`, `refuses a post without the form token`, `refuses to start a session for another site` | yes |
| **A stolen session** | `V/session.service.spec.ts`: `stores only the hash of a session`, `gives the browser a cookie that no script and no other host can read`, `changes the session at sign-in`, `ends a session after seven days, however much it is used`, `ends a session at once when an owner says so`, `takes no session that a stranger made up beforehand` | yes, for the first four |
| **Private text in an emergency file** | None yet: tasks 1738 and 1741 | no |
| **Script in incident text, names or imported data** | `test/e2e/f50-security.e2e.spec.ts`: `shows hostile text as text on the page, in the admin and in feeds`, `gives hostile text back as text from every form of the admin`, `serves no script the policy does not allow`. `S/incident-markdown.service.spec.ts`: `draws raw HTML in Markdown as text`, `keeps only https, http and mailto links`. `S/front-page.service.spec.ts`: `escapes hostile names everywhere`, `draws only links that open a page or an email`. `S/feed-document.service.spec.ts`: `shows hostile text as text in a reader`. The import comes with Core | yes |
| **The team's own HTML** (scripts come later, R4) | `S/custom-html.service.spec.ts`: `refuses a script, an event attribute and a javascript address, and names the place`, `refuses a frame and a form`. `test/e2e/status-custom-html.e2e.spec.ts`: `runs no script even when a refused text is written to the database`. `V/settings-custom-text.spec.ts`: `never draws the own HTML inside the admin`, `lets only an owner change it`. `V/settings-screen.spec.ts`: `shows the preview in a frame that cannot reach the admin`. `S/status-config.service.spec.ts`: `refuses a page and an admin on one host with HostsNotSeparate` | yes, for the first, the preview and the hosts |
| **Guessing and flooding** | `V/route-walk.spec.ts`: `counts every route, and answers 429 over its limit`. `V/rate-limit.service.spec.ts`: `answers 429 with Retry-After over the limit`, `holds over a restart and over two servers`, `limits the tries for an account without locking its owner out`. `V/request-handler.service.spec.ts`: `refuses a body over 256 KB before reading it all`, `ends a request that takes too long`. `V/settings-screen.spec.ts`: `takes a body with images only from somebody who is signed in, and never more than three of them`. `V/email-link.sign-in-method.spec.ts`: `stops a flood of one mailbox from many places, and tells the host once`, `answers the same for a known and an unknown address` | yes, for the limits and the size |
| **A made-up client address** | `V/client-address.function.spec.ts`: `believes X-Forwarded-For for the trusted number of proxies only`, `does not believe an entry that is no address`. `packages/core/src/services/status-init.service.spec.ts`: `writes one trusted proxy`. The warning of `doctor`: task 1774 | yes, for the first |
| **Reaching inside the network** | `test/e2e/f50-security.e2e.spec.ts`: `calls no address because a text names it`. No screen edits `status.yml`: the routes of appendix §D have none for it. The import's two exceptions: Core | yes |
| **The monitor's feed is read by strangers** | `S/status-config.service.spec.ts`: `refuses a monitor history inside the public store`. `V/feed-part.service.spec.ts`: `only ever reads the store`. `test/e2e/f50-security.e2e.spec.ts`: `finds no private string in any published file or log line`. The read without a key: task 1774 | yes, for the first and the last |
| **A forgotten check** | `V/route-table.service.spec.ts`: `fails the build for a route with no role`, `fails the build for a route with no limit or scope`. `V/route-walk.spec.ts`: `has every route of the design with its role, limit and scope, and no other`, `answers no other method at any address`, `asks for a new sign-in before everything only an owner may change, but for the first set-up` | yes, for the walk; the first two compile a wrong route themselves |
| **A second account through another provider** | `V/member-match.service.spec.ts`: `makes no second person for a known email from a second provider`, `links nobody who got a method, or was disabled, in between`. `V/openid-connect.sign-in-method.spec.ts`: `believes no address of a Microsoft tenant here either`, `refuses a token with a wrong signature or none, or that is not for this sign-in`, `builds the return address from adminUrl, not from Host`. `V/own-account-screen.service.spec.ts`: `adds a second method only while signed in` | yes, for the first and for the token and the address |
| **A leaked store key** | `packages/status/src/test-support/publish-pass-cleaning.spec-support.ts`: `puts a foreign change back and reports ForeignFile`. That the key shows nothing private: `finds no private string in any published file or log line` | the second only |
| **Files planted in `emergency/`** | The same file: `never deletes from emergency/ in a sweep`. Checking and showing them: task 1742 | no |
| **Somebody with the disk or a backup** | Secrets are there as hashes: `V/api-key.service.spec.ts`: `shows a key once and stores its hash`; `V/session.service.spec.ts`: `stores only the hash of a session`; `V/sign-in-link.service.spec.ts`: `keeps the token and the address out of the database and the log`. `apps/cli/src/services/cli-program.status-export.spec.ts`: `exports every table but holds no secret or hash`. The addresses of people are readable: that is accepted | yes, for the first two |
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
| No address of a person in the log | `S/log-line.function.spec.ts`: `takes an address out of every value and keeps the rest` | yes |

## 7. Tests that were checked themselves

A test that cannot fail proves nothing. On 2026-12-29 we switched off one protection at a time and ran its test.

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

**A "no" in the column "Off" is work for you or for us:** those tests were seen to pass, not seen to fail for this page.

## 8. Open: not built, or not merged yet

| What | Task | What it means for you |
|---|---|---|
| A time outside the years 2000 to 2100, sent through the API, stops all publishing | Fixed on `feat/status-page`, not in the branch that these tests ran on | Anybody with a `write` key could stop the page from changing until the time is corrected |
| A form with thousands of field names holds up the server | The same | One signed-in person, or a key, could slow the admin down |
| A form that is kept over a sign-in loses a chosen image without a word | The same | Not a hole; a surprise |
| Commands without the admin, and their refusal of private fields | 1738, 1741 | No test for that row here |
| Taking emergency files in, and showing planted ones to the team | 1742 | The same |
| `status doctor`: a proxy that is not trusted, a monitor feed that anybody can read | 1774 | The design counts on both warnings |
| `GET P/preview`, `GET P/doctor`, `POST /log` | 1762, 1774, 1742 | In appendix §D as "not built yet" |
| Backup and restore | 1769 | No test for a backup's own store |
| Drafts from the monitor | 1764 | They bring new text from the monitor to the screens |
| The page "API" in the admin, whose "Try it" may call its own host (`connect-src 'self'`) | 1783 | The only page with a wider policy. A test fails if another has it |
| The guide's words about disk encryption and a private backup store | 1777 | Design row "somebody with the disk" is a promise of the guide |
| Subscribers, email to them, the import and its two outside addresses | Core | They get their own review |

## 9. Known and accepted

- **A leaked store key can change the page** until the next full look, within an hour. It gives no access to the admin.
  Then the admin writes its files again and tells the team.
- **Sessions last 7 days.** A leaver keeps access that long unless an owner ends it. Dangerous changes ask for a sign-in
  of the last hour. Deleting an incident or a component asks for it too, but inside the screen, not in the route table.
- **The first set-up asks for no recent sign-in.** There is no page yet, and the owner has just come in.
- **A key outlives its maker** when an owner switches the person off and unticks "end their keys".
- **An owner's own CSS and HTML can make the page lie or unreadable.** It cannot run a script: the text is refused when it
  is saved, and the page's policy stops it if the check fails. The change is in the log.
- **The policy of the public page is in a tag,** because an object store sends no such header. A tag cannot forbid other
  sites to show the page in a frame. The page has no form and no session.
- **Titles in the feeds are plain text,** as RSS and Atom say. A feed reader that draws them as HTML would draw what an
  editor typed.
- **The link of the host needs only the host.** Whoever can run the command can become an owner. All owners are told.
- **The form token, and the verifier and nonce of a sign-in under way, are in the database as they are.** With the file
  alone they open nothing, since the session's own secret is there as a hash only.
- **Limits count by window,** so up to twice the number can pass where two windows meet.
- **`GET /sign-in/<method>/return` starts a session.** It is a GET that changes something, as OAuth asks. It takes a
  one-time state that belongs to the browser that began.

## 10. What nobody has checked

- No person has read the code for security, and nobody has attacked a running server.
- Real providers: Google, Microsoft, Okta and GitHub were recorded or made up on this machine.
- A real proxy, CDN, S3, R2 or Cloud Storage, and their rights. The drill (1778) does that.
- The policy in Firefox and Safari. The browser tests use Chrome or Edge.
- Timing: whether the answer for a known address takes longer than for an unknown one.
- Load from many addresses at once.
- The code of the packages it brings. With an outside surface: `openid-client`, `nodemailer`, `micromark` with its GFM
  extension, `parse5` and `@csstools/css-tokenizer` (the last two read an owner's HTML and CSS; the design's table names
  only the first three). Versions are exact and at least seven days old when they
  are taken; only `ajv` has a range, which the lockfile and the shrinkwrap of a release fix.
- The container image.
- Forms that stand on a screen only after a press, such as the question before a deletion, with hostile text. The browser
  test sends the forms that a screen shows when it opens.

## 11. Findings and signature

| # | Finding | Answer |
|---|---|---|
| | | |

Reviewed by: nobody yet. Commit: none. Date: none.

[a1]: f50-status-page-design-appendix-v1.md
[d3]: f50-status-page-design-3-v1.md
[dl]: ../../06-decisions/decision-log-phase-4-f50-v1.md
[f50]: ../../02-spec/f50-status-page.md
