---
title: The M23 proof (v1) — a page that is run without its admin
version: 1
status: draft 2026-12-30
milestone: M23
---

# The M23 proof (v1)

M23 publishes the **stainlex status page** ([F50](../../02-spec/f50-status-page.md)), the self-hosted replacement for Atlassian
Statuspage in stainlex, an open-source SDK generator with an API monitor. Its promise is that a page can be run while its admin
is dead. This page says what is proved, by which test, how large things are, and what is not proved.
The task is 1743 on [plan, tasks 3](f50-status-page-plan-tasks-3-v1.md); the list it proves is in
[design part 3 §19](f50-status-page-design-3-v1.md).

## 1. How the proof works

- **Real processes.** `status serve` and every command run from the built command line, each in a process of its own. The server
  is killed with `SIGKILL`: it finishes nothing and gives up no lease. A container takes its place in 1773.
- **A laptop has only the key of the store.** The variables of the machine are not passed on, and its home folder is empty.
- **Two stores:** a folder, and an S3 store on the machine: the in-memory bucket of the monitor behind the S3 protocol, used
  by the real AWS client. It keeps the conditions of a write.
- **No order hangs on a clock.** The S3 store holds back one call of one process until the test lets it go. The searches over
  every order are unit tests (`node-sqlite.emergency-orders.spec.ts`, `node-sqlite.publish-orders.spec.ts`); here a named few of
  those orders are made with real processes.
- **The page comes from a test seed** (X-3), in which every private value has a mark.

## 2. What is proved, and by which test

All in `test/e2e/f50-emergency.e2e.spec.ts`, but for the guide, which is in `test/e2e/f50-emergency-guide.e2e.spec.ts`.

| Promise | Test | Stores |
|---|---|---|
| A change made while the server is dead is on the page at once, and once in the database after, under the same id and address; another start adds nothing | `puts an incident on the page while the server is dead and once in the database after` | both |
| Every file and every link of the page works with nothing running but the store | `serves every file from the store with nothing else running` | both |
| A downtime that was cancelled without the admin does not start when its time has passed | `cancels a planned downtime for good, also when its time has come before the admin is back` | both |
| No private text is in the content or the name of any file: names, notes, emails, keys, sessions, idempotency keys, metadata, `status.yml` and its secrets. `emergency/`, `drill.json` and `publish.json` are among the files | `holds no private text in any file, emergency/, drill.json and publish.json included`; every other test ends with the same scan | both |
| Two command lines at once lose nothing and make nothing twice | `does the same with two CLIs in every order: …`, see below | both |
| A laptop and a server that is back may publish at the same time | `does the same with a laptop and the server that is back, whoever is first` | S3 |
| A server killed among its writes, one of which lands after the laptop has published, does no lasting harm | `loses nothing when the server is killed in the middle of publishing` | S3 |
| A page does not move to a store that ignores the conditions of a write | `refuses a store that ignores the conditions of a write` | S3 |
| Every command of [the outage runbook](../../../docs/cli/guides/status-page-outage.md) works as it is written. The test reads the commands from the page, and fails when one is left over | `works in bash as it is written, with every command it has` | S3 |
| Its PowerShell block sets the key, and the commands work after it | `works in Windows PowerShell` | S3, on Windows |

The orders of two command lines:

| The first one | The second one | What must come of it |
|---|---|---|
| has only put its change on record, and cannot publish (folder) | publishes later | both changes are on the page |
| has looked for the last time and not yet written | publishes the whole page meanwhile | the first is refused, begins again, and publishes both |
| publishes | puts its change on record meanwhile | the first looks again and publishes both |
| has looked again after publishing | puts its change on record then | the second publishes both |
| dies with its change on record | publishes | both are on the page |
| dies among the pages, and its last write lands late | has published | the next to publish puts the front page right |
| cancels a downtime | starts it, without having seen that | it stays cancelled; the start waits on Home as a conflict |
| starts a downtime | cancels it, without having seen that | it is cancelled; nothing waits |

## 3. The sizes of design part 3 §18, measured

Measured once on 2026-12-30 on Windows 11 with Node.js 24.22, on the local S3 store, with a page of 1,100 components without
groups that is 40 days old, one incident of last month and one planned downtime. A server and then a laptop opened an incident.

| What | Design | Measured |
|---|---|---|
| Writes for an update of an incident | about 20 | 20 by the server: 18 files of the page, `publish.json` and `live.json`; also one file in `passes/` that is written and deleted. By a laptop, which opened a second incident with a component: 22, its record in `emergency/` and the file in `passes/` |
| A minute in which nothing happens | 1 write, 1 list | 1 write, 1 list and 2 reads |
| Front page, 1,100 components | 385 KB; budget 500 KB; under 60 KB compressed | **539 KB**; 16 KB with gzip |
| `site.json` | — | 499 KB; 12 KB with gzip |
| `publish.json`, 1,127 files | — | 161 KB; 50 KB with gzip |
| `api/v2/summary.json` | — | 351 KB; 11 KB with gzip |
| A record in `emergency/` | — | 337 bytes |
| From the call of the API to the page in the store | a few seconds at worst | 0.6 s, with no distance to the store |
| A whole command on a laptop | — | 6 s, most of it the start of Node.js on a busy machine |
| Memory of the server | budget 256 MB | 239 MB private and 496 MB at its peak, with no limit on the heap. The image sets limits; its own measurement is in `docker/status/Dockerfile` |

Rows in SQLite, as the bytes of their content on average: incident 187, update 84, line of the change log 309, component 91,
span of a status 46, claim 39. The estimate of 150 bytes in §18 is for the deliveries of email, whose table comes with M25.

**The front page is over its budget** when no component has 90 days of history: each row then has one more bar, for the days
without information. The unit test that holds the budget draws a page whose components are older. What a reader downloads is far
under the limit all the same.

## 4. How long it takes, and where it runs

| Shard of `ci.yml` | Specs | Time here |
|---|---|---|
| `status-page` | the page's script, the admin's screens, the team's own HTML, the trial of the API, this proof | 12 min, of which this proof 10 min 40 s |
| `status-accessibility` | every screen against WCAG 2.2 AA | 7 min 40 s |

The new specs passed three times in a row. The times are of the tests, on a shared machine where the command line needs 6 s to start. Each spec file adds the time to load it.
No time on a runner of GitHub is known yet. The specs were in the shard `rest` before, but for the trial of the API, which was in none.
`tools/ci-e2e-shards.spec.ts` fails when a spec file is in no shard or in two.

A pull request runs the shards on Linux. **Windows runs them every Monday, on release branches and by hand** (`windows.yml`), and
so the PowerShell block too.

## 5. What is not proved

1. **No real cloud store was used.** That S3, R2 and Cloud Storage answer a conditional write, a list right after a write and a
   late write as the local store does is an assumption from their documentation. Nor was a CDN in front of the page.
2. **No container** is killed here, but a process; 1773 brings the image.
3. **On a folder the two command lines run one after the other.** Two that write into one folder at the same moment are tried only by
   the unit tests of `FolderPublishTarget`.
4. **The time that passes** is set in the database or in the store, not waited for: a downtime whose time has come, and the minute after
   which nobody waits for a pass that was stopped.
5. **Linux has not run this yet**: it was built and run on Windows. The first CI run of the pull request shows it.
6. The version in `npx @stainlex/cli` is the one of the branch; nothing is downloaded.
7. Emails to subscribers do not exist yet, so nothing shows that none is sent for a change that is taken in.

## 6. Faults found on the way, not mended here

1. **`publish --without-admin` can say "unchanged" and end with 0 while readers have an old front page.** It happens for a minute after
   a publisher was killed whose last write landed late: the command takes the dead one for one at work. The same command
   mends the page a minute later, and so does any change made without the admin, or the server when it is back.
2. **The runbook's commands with a line break do not run in PowerShell,** where a `\` does not continue a line. Such a command is
   refused as a whole, with "Missing expression after unary operator". The block of step 1 works, and so does every command typed on one line.
3. **A backup made while the server publishes holds its lease.** `publish --to … --state backup.sqlite` then refuses for up to two
   minutes after the backup was made, and says that another process publishes the page.
4. The front page is over its budget, see §3.
