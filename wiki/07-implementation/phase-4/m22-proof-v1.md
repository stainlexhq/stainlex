---
title: The M22 monitor proof (v1)
version: 1
status: draft 2026-12-29
milestone: M22
---

# The M22 monitor proof (v1)

M22 changes the monitor so that the [status page](f50-status-page-design-v1.md) can follow it. It ships as a monitor
release and is useful with no status page. The tasks are on [plan, tasks 1](f50-status-page-plan-tasks-1-v1.md) (1700 to
1711), the shapes in [appendix 2 §G](f50-status-page-design-appendix-2-v1.md). This page names each promise, the test that
proves it, and what no test here can show.

## 1. What ran in task 1711

Only one test was run in this task: the end-to-end test of task 1711, on 2026-12-29 from the lane root of
`status/lane-an`, with `npx vitest run --project e2e --maxWorkers=1 test/e2e/f48-acceptance-3.e2e.spec.ts -t "has the
outage in the feed"`. Result: 1 passed, 2 skipped (the other two tests of the file were left out by `-t`), test time 17 s.

Every other test below passed when its task was built and reviewed. **None was run again for this page.** `pnpm check`
was not run; the CI of the release pull request runs it, and so the specs that need the Deno and Go caches, which are not
seeded on the machine that built this page. CI must cover: the Deno sandbox specs (`pnpm seed:deno`), the Go and
Speakeasy specs, the determinism compare, and the dashboard goldens.

The monitor's image smoke test (`docker/monitor/smoke-test.sh`) was **not run**. The image is built from the packed npm
tarball of the branch (`pnpm pack:cli`, then the image job of the release workflow), which needs a full build and the
network, and the machine was above 90% CPU. The one image on that machine is the published 0.4.x one, and a smoke test of
it would say nothing about M22. The release workflow's image job runs the smoke test before it pushes.

## 2. Promises and their tests

Specs sit in `packages/monitor/src/services/` unless a path is given.

| Promise | Task | Test | Spec | Result |
|---|---|---|---|---|
| Another package can use escaping, bars and theme | 1700 | `exports escaping, bars and theme tokens from the package root` | `packages/monitor/src/page-parts.exports.spec.ts` | passed at build; not re-run |
| The dashboard's bytes did not change | 1700 | `draws the same dashboard bytes as before the split` | same | passed at build; not re-run |
| 100 hanging checks take 3.5 minutes, not 12 | 1701 | `runs 100 checks that hang to 30 s in 3.5 minutes on a fake timer` | `monitor-run.concurrency.spec.ts` | passed at build; not re-run |
| A concurrency below 1 is refused | 1701 | `refuses a concurrency below 1` | `apps/cli/src/services/monitor-concurrency.function.spec.ts` | passed at build; not re-run |
| "Failed" is decided once | 1702 | `gives one failed transition with failingSince on the first failure`, `gives none on the second failure` | `check-transition.service.spec.ts` | passed at build; not re-run |
| Every channel sends what it sent before | 1702 | `sends what every channel sent before` | `alert-payloads.acceptance.spec.ts` | passed at build; not re-run |
| An outage's start survives its end | 1703 | `keeps the start, end and failed runs of an outage after recovery`, `keeps the newest 500 outages` | `outage-log.service.spec.ts` | passed at build; not re-run |
| An old state file still reads | 1703 | `reads a state file from before M22` | same | passed at build; not re-run |
| Slow is decided in one place | 1703 | `calls a run slow when only response-time assertions failed`, `is no longer slow only after one real failure` | same | passed at build; not re-run |
| A run ends before its host kills it; unreached checks are `notRun` | 1704 | `stops starting checks at the deadline and reports the rest as not run`, `sends alerts and writes state before 300 s when 100 checks hang` | `monitor-run.deadline.spec.ts` | passed at build; not re-run |
| A check not run alerts nobody | 1704 | `does not alert for a check that was not run` | same | passed at build; not re-run |
| A run that dies has stored what it learned | 1705 | `has stored the finished checks when the run is killed at 40 s` | `partial-run-writer.service.spec.ts` | passed at build; not re-run |
| Nothing is counted twice | 1705 | `counts a check once after three partial writes` | same | passed at build; not re-run |
| A failed partial write does not stop the run | 1705 | `keeps running when a partial write fails` | same | passed at build; not re-run |
| The feed says which checks fail and since when | 1706 | `writes since and the last ten runs of each check`, `says the run is not finished in a partial feed` | `status-feed.service.spec.ts` | passed at build; not re-run |
| The feed is small and holds no secret | 1706 | `stays under 20 KB for 100 checks`, `holds host names and never a path, a query or a port`, `holds no secret and no host name that came from one` | same | passed at build; not re-run |
| The feed has letters for slow, skipped and not run | 1706 | `writes the letters for slow, skipped and not run` | same | passed at build; not re-run |
| A newer feed version is refused by name | 1706 | `refuses a newer schema version by name` | same | passed at build; not re-run |
| S3, Cloud Storage and R2 hold the feed under one key | 1707 | `writes the feed under the same key in every object store` | `packages/monitor-runners/src/services/routing.run-history-store.spec.ts` | passed at build; not re-run |
| D1 says once that it has no feed | 1707 | `says once that history in D1 has no status feed` | `packages/monitor-runners/src/services/cloudflare-workers.handler-factory.spec.ts` | passed at build; not re-run |
| Daily figures count each outcome apart and outlive the records | 1708 | `counts passed, failed, skipped and missed runs apart`, `keeps 400 days when keepDays is 30` | `check-day.service.spec.ts` | passed at build; not re-run |
| No run is lost across midnight | 1708 | `loses no run when two partial writes cross midnight` | same | passed at build; not re-run |
| D1 days fit D1's limits | 1708 | `keeps a day in D1 in groups of at most 200 checks and 90,000 bytes`, `replaces all rows of a D1 day together when a check is added` | `packages/monitor-runners/src/services/check-day-stores.spec.ts` | passed at build; not re-run |
| The summary stops growing with the days | 1709 | `no longer grows with the days kept` | `summary-days-conversion.service.spec.ts` | passed at build; not re-run |
| An upgrade loses no day and changes no figure | 1709 | `moves the old days once and loses none`, `shows the same uptime after the upgrade` | same | passed at build; not re-run |
| A D1 database without the table keeps its days | 1709 | `keeps the days in the summary while the D1 table is missing and says so` | `packages/monitor-runners/src/services/summary-days-upgrade.spec.ts` | passed at build; not re-run |
| `--dashboard s3://` writes to the bucket | 1710 | `writes an s3 dashboard to the bucket and nothing to disk` | `packages/core/src/monitor.wiring.spec.ts` | passed at build; not re-run |
| Excerpts can be off on Lambda and Workers | 1710 | `leaves excerpts out on Lambda when switched off`, and the same for Workers | `packages/monitor-runners/src/services/aws-lambda.handler-factory.spec.ts`, `cloudflare-workers.handler-factory.spec.ts` | passed at build; not re-run |
| A killed run leaves its outage in the feed, end to end | 1711 | `has the outage in the feed after a killed run` | `test/e2e/f48-acceptance-3.e2e.spec.ts` | **passed on 2026-12-29** |

The end-to-end test runs the real run service with a real folder as history. One check answers 500 at once and another
never answers. It waits for the first partial write (15 s), reads `history/feed/default.json` while the run is still
open, and then stops the run. It finds: the run not finished, the failing check in state `failing` with the letter `f`,
the hanging check absent (it had not finished), and one outage that is still open. It stops the run itself instead of
killing a process, because the built CLI was not available; what a kill leaves on disk is what the test reads.

## 3. What only a real cloud account can show

No account was used. Each item is an assumption in the code, drawn from the provider's documentation, and the first
real use on an account may refute it.

| Provider | Not confirmed |
|---|---|
| D1 | Whether the limit of 100 KB a statement counts bound values. The design assumes it does not; the largest statement is kept under 100 KB all the same |
| D1 | Whether a `batch` rolls back every statement when one fails. The daily-file replace relies on it |
| D1 | The exact error text for a missing table. The monitor recognises the missing daily table by it, to keep the days in the summary |
| D1 | The rows billed for a day's writes: the sums in the [off-production guide](../../../docs/agents/monitor-off-production-cloud.md) count rows, and D1 may bill indexes as well |
| S3 | Which permissions a bucket policy needs for the new keys, `history/days/` and `history/feed/`, and the write rate it accepts for one key every 15 seconds |
| Cloud Storage | The same two, and the limit on writes to one object a second, which the 15-second writes stay well under |
| R2 | The same two, and whether the free Class A allowance of 1 million requests holds at the write counts in the costs section |

## 4. Known gaps that ship

1. No test holds the byte size of the summary, only that it no longer grows with the days. Measured once by the author of 1709
   on 2026-12-29, with 100 checks and 30 days: 1,924 KB before, 679 KB after. The survey had measured 4.4 MB before the change, with
   other checks.
2. The Deno and Go specs and the image smoke test are covered by CI only (section 1).
