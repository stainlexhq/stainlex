---
title: The proof for Core of the status page (v1)
version: 1
status: draft 2026-12-31; the run of CI and the results of the second drill are filled in on the day of the release
milestone: M26
---

# The proof for Core of the status page (v1)

This is the gate of task 1814 for the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the self-hosted page on which a
team tells its readers what is broken. Stainlex is an open-source SDK generator with an API monitor. Core is release 0.6: status updates by
email, the import from Atlassian Statuspage and the status hub. This page says for each of the 40 acceptance lines what holds it today.

It was written by an AI agent, which opened and read each test it names. No person has checked it. **No outside person has reviewed
the security** of Core; the review follows the release
([D271](../../06-decisions/decision-log-phase-4-f50-v1.md#d271--06-is-released-before-an-outside-person-has-reviewed-the-security)).

## 1. The result

| | Lines | How many |
|---|---|---:|
| Proved by a test | 2 to 22, 24 to 31, 33 to 39 | 36 |
| Waits for the drill, with no other proof | None. For 24, 26, 28, 29 and 33 the drill adds what is real | 0 |
| Not proved | 1, 23, 32, and a part of 40 | 4 |

## 2. How to read the lines

- **Test.** The letter is the folder: **P** `packages/status/src/services/`, **S** `packages/status-server/src/services/`, **R**
  `packages/status-runners/src/services/`, **T** `packages/status/src/test-support/`, **E** `test/e2e/`, **C** `apps/cli/src/services/`. A
  file in `T` is run by the spec of a database in `R`.
- **Drill** is a step of [the second drill](core-drill-v1.md), which nobody has held yet.
- **Read** at commit `27ffb4a8a` on 2026-12-31. The tests marked **new** were written for this page, and each was seen to fail once.
- **Run.** On 2026-12-31, on Windows with one worker, the unit specs of lines 24 to 40 and the new tests: 35 files, 339 tests, green. **Not run for
  this page:** the tests in `test/e2e/`, and most unit specs of lines 2 to 22. CI runs them all; its run on the commit of the release is
  still to be written here: ______

## 3. The lines of Preview

| # | Promise | What holds it | Result |
|---|---|---|---|
| 1 | A stranger has a live page in 15 minutes | E `f50-guides.e2e.spec.ts`: `runs every command block of the quickstart, in %s`, in bash and PowerShell. It times nobody | **Not proved.** Nobody who does not know the product has tried it, with a clock. The second drill does not either |
| 2 | With admin and monitor stopped, every file loads from the store | E `f50-emergency.e2e.spec.ts`: `serves every file from the store with nothing else running`, on a folder and an S3 store | Proved |
| 3 | An open page says after ten minutes that it may be out of date, and ends on the new page behind a late CDN | E `status-page-script.e2e.spec.ts`: `says the page may be out of date after ten minutes`; `ends on the new page behind a CDN that is 30 seconds late` | Proved |
| 4 | On 390 pixels: a title, a component, a start, one button, and on the page within 90 seconds | E `f50-accessibility-forms.e2e.spec.ts`: `schedules downtime on a phone with the keyboard alone, and it is on the page`. S `downtime-new-screen.service.spec.ts`: `is on the page within 90 seconds` | Proved. The tests move the clock by a minute and start the publish themselves |
| 5 | Downtime over a clock change is right in both zones | P `local-time.service.spec.ts`: `moves a time that does not exist forward by the jump and says so`; `takes the first of a time that happens twice and offers the second`; `gives the right end for a window across a clock change`. **New:** S `downtime-new-screen.zones.spec.ts`: `has the right start and end for both when the clocks change $change`, once where the person is and once where the page is, from the form to the public page | Proved. Until now no test had two zones and a clock change together |
| 6 | A draft and an alert within five minutes, nothing public, one click with the true start | S `draft-alert.service.spec.ts`: `has a draft and an alert within five minutes and nothing public`; `publishes with the time of the first failure` | Proved |
| 7 | One draft from every other run, and from two hours of flapping; five minutes after maintenance | S `draft-alert.service.spec.ts`: `makes one draft from two hours of flapping`; `makes one draft from two hours in which a check %s`; `opens a draft five minutes after maintenance that did not help`. S `automatic-incident.spec.ts`: `makes one incident from two hours in which a check fails and works every three minutes` | Proved |
| 8 | An automatic component publishes and resolves; a person's update stops that; one good run resolves nothing | S `automatic-incident.spec.ts`: `publishes and resolves by itself`; `changes nothing after a person has added an update`; `resolves nothing after one good run from a quiet feed` | Proved |
| 9 | A check that cannot run and a stopped monitor open nothing and are no downtime | S `feed-part.service.spec.ts`: `opens nothing, turns nothing red and takes nothing off the uptime for %s, and when it is back`, for both | Proved |
| 10 | `--without-admin` with no other secret; two people at once; both taken in once, at the same addresses | C `cli-program.status-without-admin.spec.ts`: `opens an incident with every other secret unset`. E `f50-emergency.e2e.spec.ts`: `puts an incident on the page while the server is dead and once in the database after`; `does the same with two CLIs in every order: …`. R `node-sqlite.emergency-orders.spec.ts`: `shows both incidents when two laptops write at once` | Proved |
| 11 | Downtime that was cancelled without the admin does not start | E `f50-emergency.e2e.spec.ts`: `cancels a planned downtime for good, also when its time has come before the admin is back`. S `time-part.service.spec.ts`: `does not start downtime that was cancelled from a laptop` | Proved |
| 12 | A file that does not fit is a conflict, and the next ones are taken in | T `emergency-intake-conflicts.spec-support.ts`: `joins a misfit to the timeline and shows a conflict`; `keeps an unreadable file and goes on with the next` | Proved |
| 13 | `sign-in-link` works with provider and email gone; a known email from a second provider gets nowhere | C `cli-program.status-sign-in-link.spec.ts`: `works with every provider and mail unreachable`. S `sign-in-link.service.spec.ts`: `makes the first person an owner`. S `member-match.service.spec.ts`: `makes no second person for a known email from a second provider` | Proved |
| 14 | A publish stopped at every write ends the same | T `publish-pass-stops.spec-support.ts`: `ends with the same files after a stop at every write`. The deletes: T `publish-pass-cleaning.spec-support.ts`, as line 15 | Proved |
| 15 | A deleted incident is gone after one pass | T `publish-pass-cleaning.spec-support.ts`: `removes a deleted incident from every file in one pass` | Proved |
| 16 | A backup on an empty host gets back what came after it; ordinary CLI writes start no restore | R `node-sqlite.restore-catch-up.spec.ts`: `brings back incidents published after the backup`; `starts no restore after ordinary CLI writes` | Proved. Drill 22 does it with subscribers |
| 17 | The clean-up deletes one of every kind of old row | T `status-retention-contract.spec-support.ts`: `deletes one of every kind of old row with all its neighbours present`. It fails for a table that has neither a rule nor a reason for none, so Core's tables are in it | Proved |
| 18 | `/api/v2` has every key of Statuspage, with the same types | P `api-v2-summary.service.spec.ts`: `has every key of the live files, with the same types` | Proved, against recorded files |
| 19 | Every admin route refuses no session, a wrong role and another origin; a route with no role fails the build | S `route-walk.spec.ts`: `calls every route as every role, with no session and from another origin`, over all routes of the server, those of Core too. S `route-table.service.spec.ts`: `fails the build for a route with no role` | Proved |
| 20 | Hostile text is text on the page, in the admin, in feeds and in email | E `f50-security.e2e.spec.ts`: `shows hostile text as text on the page, in the admin and in feeds`; `gives hostile text back as text from every form of the admin`. P `subscriber-mail.service.spec.ts`: `shows hostile text as text`; `keeps a line break in a name out of the headers` | Proved. For email it is the message as written; no mail program was tried |
| 21 | Nothing private in a public file, no subscriber's address there or in the log | E `f50-security.e2e.spec.ts`: `finds no private string in any published file or log line`. E `f50-emergency.e2e.spec.ts`: `holds no private text in any file, emergency/, drill.json and publish.json included`. E `f50-mail.e2e.spec.ts`: `finds no address in any public file or log line` | Proved |
| 22 | The public page passes an automated WCAG 2.2 AA check | E `f50-accessibility.e2e.spec.ts`: `passes the WCAG 2.2 AA rules on every page, light and dark`, the hub and the sign-up form too | Proved for the automated part, which is all the line asks since D270. **No person has used it with a screen reader** |
| 23 | A person has reviewed the admin's security | None. Task 1779 | **Not proved.** It follows the release (D270) |

## 4. The lines of Core

| # | Promise | What holds it | Result |
|---|---|---|---|
| 24 | 10,000 people at 10 a second through a kill; at most 5 twice | E `f50-mail.e2e.spec.ts`: `reaches 10,000 people through a kill`. S `delivery-sender.stops.spec.ts`: `goes on after a stop at every write, with nobody lost and at most five twice` | Proved. CI sends 50 a second. At 10 it was run once by hand on 2026-12-31 ([M25 proof](m25-proof-v1.md) §3), before the last change of the sender (`fbcb9723b`). Drill 19 cuts the power, with a real provider |
| 25 | A second update reaches people once, with the newest text | E `f50-mail.e2e.spec.ts`: `gives the newest text once to whoever an update has not reached yet`. S `delivery-sender.service.spec.ts`: `sends only the newest text to those not yet reached` | Proved. For some seconds after the second is saved, people can still get the first, and then the second |
| 26 | With the store down, email starts within two and a half minutes | E `f50-mail.e2e.spec.ts`: `starts the mail of an update within two and a half minutes with the store down` | Proved. Drill 20 repeats it |
| 27 | An incident post succeeds at the first try during 1,000 sign-ups a minute | E `f50-mail.e2e.spec.ts`: `posts an incident at the first try while 1,000 people sign up in a minute`. S `sign-up.load.spec.ts`: `posts an incident at the first try during 1,000 sign-ups a minute` | Proved |
| 28 | One POST leaves; no sending before a test email's signature covers both headers | E `f50-mail.e2e.spec.ts`: `leaves by one POST of a mail program, with no cookie and no redirect`; `offers no sign-up until the signature of a test email covers both headers to leave`. S `test-email-screen.service.spec.ts`: `keeps sending off until DKIM covers both headers` | Proved, with a signature that the test wrote. **Drill 6, 10 and 15** show whether a real provider signs both, and the button of a real mail program |
| 29 | An import previews, imports, stops and goes on; again, it changes nothing, keeps an edit, brings back nobody who left; an outage of that day counts | S `import-screen.service.spec.ts`: `imports a recorded account end to end`; `goes on by itself when the server was stopped while it wrote`. S `import-again.spec.ts`: `goes on after a stop in every batch`; `changes nothing on a third run`; `keeps an edit made here and names it`; `brings back nobody who left`. S `import-uptime.service.spec.ts`: `counts an outage on the day of the import`. E `f50-import.e2e.spec.ts`: `imports, keeps an edit made here, and imports again` | Proved, against a recorded account. Drill 9 and 23 use a real one |
| 30 | A CSV row with no proof is asked once, and gets nothing else until yes | S `subscriber-list-import.service.spec.ts`: `asks a CSV row without proof once and sends it nothing else` | Proved |
| 31 | 1,100 components and 25,000 people stay inside the budgets | E `f50-load.e2e.spec.ts`: `writes nothing but live.json in a quiet minute`; `publishes ten updates in an hour while mail is going out`; `stays under 100 KB compressed and 256 MB with 1,100 components and 25,000 people` | Proved. The figures for the machine of 1 GB ([load proof](f50-load-proof-v1.md)) are from before three later fixes and were not measured again. On Windows the test does not hold the memory |
| 32 | A person has reviewed sign-up, the queue, the import and the hub's calls | None. Task 1813 | **Not proved.** It follows the release (D271) |
| 33 | Twenty addresses, two buttons, and within two minutes each name, state and link is public | E `f50-hub.e2e.spec.ts`: `shows twenty pages, one stopped, one in trouble, from the paste to the public files` | Proved, over real HTTPS on one machine. Drill 24 reads two real pages |
| 34 | "All" and `none` only when every page was read and is well | P `hub-headline.service.spec.ts`: `says all only when every page was read and is well`, over 584 mixes. P `api-v2-linked-page.function.spec.ts`: `never says none in api v2 while one of a hub is not known`; `counts each state of a hub as the component status it is named after` | Proved for the pages that are read. A link without a state is not counted, by design ([hub, H6](f50-status-page-design-hub-v1.md)): two pages that are well and a link give "All systems operational", and a hub of links alone gives `none` with "This page has no state of its own." |
| 35 | A silent page keeps its state for five minutes, then none, with the time; a stopped admin takes all away after ten; `--without-admin` publishes none | R `node-sqlite.linked-page-publish.spec.ts`: `says that nothing is known five minutes after the last read, though nobody writes it`. E `f50-hub.e2e.spec.ts`: `takes every green state away when the admin is stopped`. P `emergency-linked-page.function.spec.ts`: `publishes every linked state as unknown without the admin and calls no other host` | Proved |
| 36 | No request reaches a private address, by number, name, redirect or changed DNS | R `node-guarded-fetch.service.spec.ts`: `refuses a name with one private address among public ones`; `follows no redirect to %s`; `connects to the address it checked when the DNS answers differently the second time`; `refuses http, another port, a name without a dot and a user in the address` | Proved |
| 37 | HTML, too large, too slow or a wrong shape is "No information", and no text of another page is public | **New:** S `linked-page-part.service.spec.ts`: `knows no state from HTML, an answer that is too large or too slow, or one of the wrong shape`. R `node-guarded-fetch.service.spec.ts`: `cuts an answer that unpacks to more than its limit`; `gives up after its time, also when bytes keep coming`. P `linked-page-list.service.spec.ts`: `says of each line what is known and since when`. E `f50-hub.e2e.spec.ts`, as line 33, searches every public file | Proved. The name is the one exception: it is offered once, and is the team's from then on |
| 38 | A page that lists itself is refused; two hubs pass no state on | S `linked-page-list-screen.service.spec.ts`: `refuses this page itself, the admin and a page already there, each with its reason`. S `api-linked-page.service.spec.ts`: `refuses our own hosts and a page that is there, when one is added and when it changes`. **New:** P `api-v2-linked-page.function.spec.ts`: `passes no state on between two hubs that list each other`, with the files that a hub of ours writes | Proved. Until now the hub in the test was written by hand |
| 39 | The sign-up of a hub says that it brings news of the hub only; a changed state sends no mail | P `sign-up-form.service.spec.ts`: `says that a sign-up brings news of this page only`. S `linked-page-telling.spec.ts`: `sends no mail when the state of a listed page changes, and one for an incident of its own` | Proved |
| 40 | The other pages of an imported account are offered; a hub can be set up by API and CLI alone | S `import-screen.service.spec.ts`: `offers the other pages of the account as a list`. C `cli-program.status-hub.spec.ts`: `adds twenty addresses from one command`; `runs every command block of the guide as it is written`. S `api-linked-page.service.spec.ts`: `adds a page with a write key and refuses a read key` | **Not proved in full.** The first half is. The list of a hub can be filled, changed and emptied by API and CLI. But making the page, making the first API key and the title of the list have a screen and neither a call nor a command, so a person opens the admin once |

## 5. What was found

1. **Line 40 says more than the product does**, as above. No test shows it, since there is no call that could fail: the
   [API reference](../../../docs/cli/guides/status-page-api.md) and [the commands](../../../docs/cli/commands/status.md) have none for a
   page, a key or the title. Either the line is narrowed to the list, or the three are built. That is for the user to decide.
2. **The proofs before this one, read again.** Every test they cite exists and checks what they say. Two are in another file than the
   M25 proof says: `goes on after a stop at every write, …` and `keeps the Message-ID of a repeated message` moved to
   `delivery-sender.stops.spec.ts`. The M25 proof calls lines 29 and 30 not proved; the import has been built since.
3. **The note of 2026-12-30 in F50** said that lines 4, 7 and 9 were not fully proved. The Preview proof had them proved the same day. A new
   note says so.

## 6. What else the gate asks

| Question | Answer |
|---|---|
| `lastReleaseBefore` of the schema steps | `0.5.1` in steps 2, 3 and 4, which is the newest tag. Step 1 is as 0.5.1 shipped it. **If a 0.5.2 comes out first, the three change** |
| D271 is recorded | Yes, in the decision log, with its cost. The README and the guides about hosting, email and privacy say it |
| The spec has its dated note | Yes, of 2026-12-31 |
| Every page that `docs/cli/index.md` names exists | Yes, and so does the target of every other link between files in `docs/` and the README |
| `--help`, docs and skill name the same commands | Yes. `pnpm harness` writes the command pages and the skill from the commands themselves and finds no difference |

## 7. What a person must still do

1. **Hold the [second drill](core-drill-v1.md)**, gate G5: about 40 minutes of the owner. Step 6 comes first: if the provider does not
   sign both headers, no sign-up opens.
2. **Decide line 40** (§5, 1).
3. **See the run of CI on the commit of the release**, Linux and Windows, the shard `status-mail` above all, and write it into §2.
4. **Look at the emails** in a real mail program and on a phone. Drill 12 does it.
5. **Say release.** After it: the review of the security (lines 23 and 32), a stranger with a clock (line 1), and somebody with a screen reader.
