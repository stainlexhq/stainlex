---
title: The proof for the first release of the status page (v1)
version: 1
status: draft 2026-12-30; the run and the commit are filled in on the day of the release
milestone: M24
---

# The proof for the first release of the status page (v1)

This is the gate of task 1780 for the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the self-hosted
page on which a team tells its readers what is broken. Stainlex is an open-source SDK generator with an API monitor.
The page says, for acceptance 1 to 22 of F50, one line each: the test that proves it, the run, and the date. A line
with no test that proves it says **not proved**.

What the user decided on 2026-12-30 is in [D270](../../06-decisions/decision-log-phase-4-f50-v1.md#d270--the-status-page-is-released-before-the-outside-review-and-without-the-walk-by-a-person):

- **No outside person has reviewed the security** of the admin before this release. The review follows it. Acceptance 23 is
  not part of this page.
- **No person has walked the page with a screen reader.** Acceptance 22 is the automated part only.

The page was written by AI agents. Automated tests check it. Nobody outside has reviewed its security.

## 1. How to read the lines

- **Test.** Each test was opened and read. Its file is in the folder named by the letter before it:
  **P** is `packages/status/src/services/`, **S** is `packages/status-server/src/services/`, **R** is
  `packages/status-runners/src/services/`, **T** is `packages/status/src/test-support/`, **E** is `test/e2e/`, **C** is
  `apps/cli/src/services/`. A file in `T` is run by the spec of a database in `R`, for example
  `node-sqlite.publish-pass.spec.ts`.
- **Run.** Pull request #91. `<run>` and `<commit>` are the last run of the full gate and the commit it ran on. They are filled in
  on the day, and every line shares them. The date of the run goes there too. The date in the lines is the day the test was read.
- **Real world.** The [outage drill](preview-drill-v1.md) of 2026-12-30 showed some lines with real providers (Google Cloud,
  Cloudflare R2, GitHub, Gmail). It is [recorded here](preview-drill-record-v1.md). A drill is no test: it was held once, and an agent did
  most of it.
- **The shards.** `status-page` runs `status-page-script`, `status-admin-components`, `status-admin-incidents`,
  `status-custom-html`, `status-api-trial`, `f50-emergency`, `f50-guides` and `f50-security`; `status-accessibility` runs
  `f50-accessibility` ([`ci.yml`](../../../.github/workflows/ci.yml)). The other tests are unit specs.

## 2. The 22 lines

Run for every line: pull request #91, `<run>`, `<commit>`. Read on 2026-12-30.

| # | Promise | Test | Real world | Result |
|---|---|---|---|---|
| 1 | Somebody who has never seen stainlex has a live page in 15 minutes | E `f50-guides.e2e.spec.ts`: `runs every command block of the quickstart, in bash` and `…in PowerShell` run every command of the five steps. They time nobody | None: the drill was held by the user and an agent, who know the product | **Not proved.** The commands run. That a stranger gets there in 15 minutes, with a clock, nobody has tried |
| 2 | With the admin and the monitor stopped, every page, feed and file loads from the store | E `f50-emergency.e2e.spec.ts`: `serves every file from the store with nothing else running`, on a folder and on an S3 store | Step 3: the page answered 340 of 340 requests, every ten seconds, from 15:51 to 16:21 while the server was off | Proved |
| 3 | An open page says after ten minutes that it may be out of date, and ends on the new page behind a late CDN | E `status-page-script.e2e.spec.ts`: `says the page may be out of date after ten minutes`; `ends on the new page behind a CDN that is 30 seconds late` | Step 3: "This page may be out of date." at 16:00:20, ten minutes after the server stopped | Proved |
| 4 | On 390 pixels a signed-in person schedules downtime with a title, one component and a start, and it is on the page within 90 seconds | S `downtime-new-screen.service.spec.ts`: `schedules with a title, one component and a start on 390 pixels`; `is on the page within 90 seconds`. E `f50-accessibility-forms.e2e.spec.ts`: `schedules downtime on a phone with the keyboard alone, and it is on the page`, in a real browser 390 pixels wide | None | Proved. The test moves the server's clock by one minute and starts the publish itself |
| 5 | Downtime across a clock change, at a time that does not exist or that comes twice, has the right start and end | P `local-time.service.spec.ts`: `moves a time that does not exist forward by the jump and says so`; `takes the first of a time that happens twice and offers the second`; `gives the right end for a window across a clock change`. S `downtime-new-screen.service.spec.ts`: `shows the time in my zone, in UTC and in the page zone`; `offers the second 01:30 on the day it happens twice`; `says where a start went that does not exist` | None | Proved |
| 6 | A failing service has a draft and a team alert within five minutes, nothing public, and one click publishes with the true start | S `draft-alert.service.spec.ts`: `has a draft and an alert within five minutes and nothing public`; `publishes with the time of the first failure` | Step 2: the draft came about 2 minutes after the failure, the user published from the phone, 3 minutes 7 seconds in all | Proved |
| 7 | A check that fails every other run opens one draft; two hours of flapping make one; a failure through maintenance opens a draft five minutes after it | P `signal-state.service.spec.ts`: `confirms a check that fails every other run`. S `draft-alert.service.spec.ts`: `makes one draft from two hours of flapping`; `makes one draft from two hours in which a check fails for three minutes and works for three`; `…fails once every three minutes`; `opens a draft five minutes after maintenance that did not help`. S `automatic-incident.spec.ts`: `makes one incident from two hours in which a check fails and works every three minutes` | None | Proved. The team gets four messages about the one draft in the two hours, and one about the one incident |
| 8 | An automatic component publishes and resolves by itself, stops once a person adds an update, and a quiet feed that returns resolves nothing | S `automatic-incident.spec.ts`: `publishes and resolves by itself`; `changes nothing after a person has added an update`; `resolves nothing after one good run from a quiet feed` | None | Proved |
| 9 | A check that cannot run, and a monitor that has stopped, never open an incident and never count as downtime | S `feed-part.service.spec.ts`: `treats a skipped check as unknown and tells the team`; `treats an old feed as quiet, never as down`. P `signal-state.service.spec.ts`: `leaves skipped and not-run letters out of the count`. S `feed-part.service.spec.ts`: `opens nothing, turns nothing red and takes nothing off the uptime for a monitor that has stopped, and when it is back`; `…for a check that cannot run, and when it is back` | None | Proved. Two days of silence on an automatic component: no incident and no draft, the component stays operational, and the published page says 100% for 90 days, during it and after |
| 10 | With the admin killed, `incident open --without-admin` puts an incident on the page, two people at once both appear, and the admin takes both in once at the same addresses | E `f50-emergency.e2e.spec.ts`: `puts an incident on the page while the server is dead and once in the database after`; `does the same with two CLIs in every order: …`. R `node-sqlite.emergency-orders.spec.ts`: `shows both incidents when two laptops write at once` | Step 4: two commands at the same moment, 7 and 10 seconds, both on the page. Step 6: both in the admin, once | Proved |
| 11 | Downtime cancelled without the admin does not start when the admin returns after the start | E `f50-emergency.e2e.spec.ts`: `cancels a planned downtime for good, also when its time has come before the admin is back`. S `time-part.service.spec.ts`: `does not start downtime that was cancelled from a laptop` | Steps 5 and 6: cancelled at 16:03:20, ten minutes before the start; the server came back after it, and it did not begin | Proved |
| 12 | An emergency file that does not fit is shown as a conflict, and the files after it are taken in | T `emergency-intake-conflicts.spec-support.ts`: `joins a misfit to the timeline and shows a conflict`; `keeps an unreadable file and goes on with the next`. P `emergency-publish.service.spec.ts`: `leaves a file it cannot read, names it, and shows the others` | None | Proved |
| 13 | With the identity provider and email both unreachable, `sign-in-link` lets an owner in, and a known email from a second provider makes no second person | C `cli-program.status-sign-in-link.spec.ts`: `works with every provider and mail unreachable`. S `sign-in-link.service.spec.ts`: `makes the first person an owner`. S `member-match.service.spec.ts`: `makes no second person for a known email from a second provider` | Step 7: with GitHub blocked, the link signed in as the same owner and a second use was refused. An agent did it, with a made-up return from GitHub | Proved |
| 14 | A publish stopped after every write is, at its next pass, the same as one that was never stopped | T `publish-pass-stops.spec-support.ts`: `ends with the same files after a stop at every write`, run by R `node-sqlite.publish-pass.spec.ts` | None | Proved |
| 15 | A deleted incident is gone from every public file after one pass | T `publish-pass-cleaning.spec-support.ts`: `removes a deleted incident from every file in one pass`, stopped at every write and delete too | None | Proved |
| 16 | A backup restored on an empty host brings back what came after it, and an ordinary return after CLI writes starts no restore | R `node-sqlite.restore-catch-up.spec.ts`: `brings back incidents published after the backup`; `starts no restore after ordinary CLI writes` | Step 9: the server was lost and a new one was back with the backup after 95 seconds. The text, history and all 8 incidents and downtimes were the same. The machine was the same one, emptied, not another | Proved |
| 17 | The clean-up deletes one of every kind of old row, with all its neighbours present | T `status-retention-contract.spec-support.ts`: `deletes one of every kind of old row with all its neighbours present`, run by R `node-sqlite.status-store.spec.ts` | None | Proved |
| 18 | The `/api/v2` files have every key of Statuspage's live files, with the same types | P `api-v2-summary.service.spec.ts`: `has every key of the live files, with the same types` | None | Proved. The keys come from the files of [raw 15](../../99-method/raw/15-statuspage-atlassian-research.md), not from a live account |
| 19 | Every admin route refuses a request with no session, a wrong role or another origin, and a route with no role fails the build | S `route-walk.spec.ts`: `calls every route as every role, with no session and from another origin`. S `route-table.service.spec.ts`: `fails the build for a route with no role` | None | Proved |
| 20 | Hostile text is shown as text on the page, in the admin and in feeds | E `f50-security.e2e.spec.ts`: `shows hostile text as text on the page, in the admin and in feeds`; `gives hostile text back as text from every form of the admin`; `serves no script the policy does not allow`. E `status-custom-html.e2e.spec.ts`: `runs no script even when a refused text is written to the database` | None | Proved for the page, the admin and the feeds. Email does not exist yet (Core) |
| 21 | No draft, member name or note is in any published file, `emergency/` included | E `f50-security.e2e.spec.ts`: `finds no private string in any published file or log line`. E `f50-emergency.e2e.spec.ts`: `holds no private text in any file, emergency/, drill.json and publish.json included` | None | Proved. Subscribers do not exist yet (Core) |
| 22 | The public page passes an automated WCAG 2.2 AA check | E `f50-accessibility.e2e.spec.ts`: `passes the WCAG 2.2 AA rules on every page, light and dark`, with the rules of axe-core for WCAG 2.2 AA, on the public page and on the admin | None | Proved for the automated part only. **No person has tried it with a screen reader** (D270) |

## 3. What is not proved

1. **Line 1.** Nobody who does not know the product has made a page with the five steps. The drill was held by people who know it.
2. **Line 22.** A person with a screen reader has not tried the page. The [walk](f50-accessibility-proof-v1.md) waits for whoever offers.
3. **Acceptance 23.** No outside person has reviewed the security of the admin. The [brief for the review](preview-review-brief-v1.md)
   is written, and the review follows this release.
4. **Lines 2, 3, 6, 10, 11, 13 and 16** were seen by the drill once, in a short version. The key of the store was replaced by a wrong one, and
   not revoked. GitHub's return was made up. The backup was an hour old. The lost server was replaced on the same machine.
5. **No time of a CI run on Linux is known yet.** A pull request runs the shards on Linux. Windows runs them every Monday, on release
   branches and by hand.
6. **Email.** The page sends no email to subscribers, and imports nothing from Statuspage. Both come with the next release, so
   every claim about them (20 and 21 for email, 24 to 32) is open.

## 4. To fill in on the day of the release

- `<run>`: the last run of the full gate on pull request #91.
- `<commit>`: the commit it ran on.
- The date of that run.
