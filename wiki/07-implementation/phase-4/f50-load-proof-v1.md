---
title: The load proof of the status page (v1)
version: 1
status: draft 2026-12-31
milestone: M26
---

# The load proof of the status page (v1)

[Design part 3 §18](f50-status-page-design-3-v1.md) works out what the **stainlex status page** ([F50](../../02-spec/f50-status-page.md))
must carry. The page is the self-hosted replacement for Atlassian Statuspage in stainlex, an open-source SDK generator with an API
monitor. This page puts a measured figure beside each estimate, and says what is not measured. The task is 1810 on
[plan, tasks 7](f50-status-page-plan-tasks-7-v1.md); acceptance 31 of F50 rests on it.

It was written by an AI agent. No person has checked the figures.

## 1. What was measured, and on what

- **The page:** 1,103 components in 37 groups, 100 listed status pages that are read each minute, 1,000 incidents over five years with four
  updates each, 25,000 people who get everything and 2,500 who chose three components, and the 1,000,000 deliveries of the last 30 days: 40
  updates to 25,000 people. The database is 100 MB, and 122 MB with its log. The seed is `test/benchmark/status-page-seed.ts`.
- **The server** is the real command, `stainlex status serve`. The store is an S3 store, the provider an SMTP server with TLS and the listed
  pages an HTTPS server, all three on the same machine as the test.
- **The small machine:** a container with **1 GB of memory, no swap and one processor**, of the image of `docker/status/` with the command line
  of this branch, on 2026-12-31. The image limits the heap of Node.js to 128 MB. 1 GB is the smallest machine that the
  [drill](preview-drill-preparation-v1.md) of 2026-12-30 ran on. That one had a processor that is shared, and is slower than this.
- **The server measures its own stalls** (`perf_hooks`), since the test, which is also the store and the provider, can be slow itself.

## 2. How to run it

| Run | What it does | Time |
|---|---|---|
| CI, shard `status-mail`: `test/e2e/f50-load.e2e.spec.ts` | Ten updates in 100 seconds, while emails go out at 10 a second. It does not wait for the last email. On Linux the server runs in a container of 256 MB, of the image that CI builds before (since 2026-12-31) | 8 min, and the image |
| `pnpm benchmark:status`, by hand | Ten updates in ten minutes at 25 emails a second, until the last person has the newest one. That is six times as many updates in the time and more than twice as many emails as the design says. Also the 10,000 people of the [email proof](m25-proof-v1.md) at 10 a second | 60 min |
| The same with `F50_STATUS_IMAGE=<image>`, and `F50_STATUS_MEMORY` and `F50_STATUS_CPUS` | The server runs in a container of that size | |

The three tests: `writes nothing but live.json in a quiet minute`; `publishes ten updates in an hour while mail is going out`; `stays under 100
KB compressed and 256 MB with 1,100 components and 25,000 people`.

## 3. The figures

**On the small machine**, the run by hand of 2026-12-31, 35 minutes and 31 seconds from the first of the ten updates until the last of 25,000 people had
the newest one:

| Question of §18 | Estimate or budget | Measured |
|---|---|---|
| From the call to the page in the store | a few seconds at worst | 2.6 s in the middle, 3.1 s at worst. The call itself 51 ms, at worst 85 ms. The store was on the same machine: see §4, 1 |
| Files per update of an incident | about 20 | 20, [measured before](m23-proof-v1.md) |
| Writes when nothing happens | 1 `live.json` and 1 list a minute | The same, and 2 reads, with 100 listed pages read all the while |
| `/healthz` while a big update goes out | no estimate; the image allows 5 s | 12 ms in the middle, 0.4 s for 99 in 100, 1.2 s at worst. 6,662 requests, none refused |
| Home, the subscribers and the incidents in the admin meanwhile | — | 52 to 67 ms in the middle, 0.6 s for 99 in 100, 1.5 s at worst |
| The longest time in which the server answered nobody | — | 1.1 s, while it draws the page |
| Emails | 10 a second; the largest plan, 25,000 people, in 42 min | 23 a second in the ten minutes with an update each, of the 25 that were allowed, and 15 a second in the 25 minutes after them. 37,547 emails in all instead of 250,000, since the newest wins, and nobody got the newest twice |
| Memory of the server | budget 256 MB | 224 MB at most |
| Front page | budget 100 KB compressed and 1 MB raw | 36 KB and 784 KB |
| `publish.json`, `site.json`, `api/v2/summary.json` | — | 453, 607 and 457 KB; 144, 31 and 21 KB with gzip |
| All public files | — | 3,240 files. 21 MB after ten updates, of which 6 MB are the ten older models that are kept for a day; 42 MB at the end, see §4, 2 |
| Database, 40 updates a month | some 60 MB at 10,000 people | 100 MB at 25,000 |

**In a container of 256 MB,** with the pace of CI: 219 MB at most, the page after 2.4 s and at worst 3.2 s, `/healthz` at worst 1.3 s. The kernel ended
nothing. **With Node.js 24.24** in place of the image's 26.15: 231 MB at most.

**The memory, measured again** on 2026-12-31 after the import, the restore and the 32 uploads at a time (§5) had joined, one processor, the pace of CI:

| The server | Memory at most |
|---|---|
| The image, in a container of 256 MB, two runs | 216 and 231 MB |
| The same with a store that takes 0.4 s for each call | 207 MB |
| The image, in a container of 1 GB | 215 MB |
| The same with 8 uploads at a time, as before | 218 MB |
| The bundle of the image on Node.js 24.22, 1 GB | 218 MB |
| The files of `pnpm build` on Node.js 24.22, on Linux without a container, as CI ran it | 324 MB; 328 MB on GitHub |

The kernel ended nothing. The peak comes while the server draws the whole page for the first publishing, and the uploads add nothing that can be
seen: all files of a pass are 14 MB, and the server holds them until the pass ends, whatever is on its way. Some 63 MB are the program file of Node.js
and its libraries.

**What the test holds the image to** (since 2027-01-01). The figures above count pages of files, which the kernel takes back when memory is short. On
GitHub they came to 259 MB in a container of 256 MB (268 MB in the units here), which worked well. So the test asks for what is promised: in the container of 256 MB the
kernel ends nothing, every answer and every update comes in its time, and **what the kernel cannot take back stays under 225 MB**. That is
`anon`, `shmem`, `kernel` and `sock` of the container without `slab_reclaimable`, looked at ten times a second from the start, so also while the first page is drawn. It was
179 MB at most here, in two runs. On GitHub it is not measured yet; 259 MB without the 63 MB of files makes some 198. Above 225 MB too little stays for the files
that the server works with: with 80 MB more, held on purpose, it ended before its first publishing was done, and the test failed. So it did in a container of 128 MB,
where the kernel ended the server.

**On Windows 11** with Node.js 24, 16 processors and the pace of CI: the page after 2.9 s, at worst 3.3 s; `/healthz` at worst 1.2 s. The process has 294 MB
there. Windows counts what processes share too, and the budget is for the image, so the test holds only a server in the image to it.

## 4. What does not hold, or is not known

1. **The store was near.** Tried once, before what §5 says was mended, on Windows with 0.4 s added to every call of the store, which is slow: an update was public after 7 s.
   **The first publishing of the whole page, 3,240 files, took 4 minutes and 9 seconds,** 8 files at a time. The server gives a part two
   minutes, so the team was told that publishing failed, although it went on and ended well. The same was to be expected after an import of years
   of incidents, or when the store has lost its files. With the near store it took 15 s here, and 2 minutes in the small container.
2. **An open incident wrote a new edition each minute** (mended, see §5). While a component is down, its uptime falls, and with it changes the model: about 10
   writes a minute instead of 1, and one more `site/<hash>.json` of 0.6 MB, which stayed for a day then. The run by hand had 34 more of them than the
   ten updates, one a minute, and 42 MB of public files at its end. An incident that is open for a whole day then has 14,000 writes and 0.9 GB in the store. §18 counts neither. It
   costs money and no reader notices.
3. **Updates in quick succession slow the emails down.** With one every ten seconds only 5 to 7 emails went out in a second, since the server
   draws the page and sets the older messages aside meanwhile. With one a minute it was 23. **Why it was only 15 after the last update is
   not known.** Both are above the 10 of the design, but `perSecond: 50`, which §18 names too, is out of reach for the small machine.
4. **A processor that is shared,** as the one of the smallest cloud machines, was not tried. The times grow with it.
5. **Readers were not measured.** The CDN answers them, and there is none here. That is the row "Readers" of §18.
6. **D1** was not measured: the estimate of its writes stands.
7. **The hour of the design was not waited for.** The run by hand is ten minutes of updates, which is harder.
8. **The memory of an import** at this size was not measured.
9. **Quick updates to a slow store.** With 0.4 s for each call and an update every ten seconds, one was public after 10 s in the middle and after 78 s
   at worst (2026-12-31, on a machine with other work). Why one took that long is not known.

## 5. Found and mended

**The test held another program to the budget** (2026-12-31). CI measured 328 MB, over the 256 MB. It ran what `pnpm build` leaves, thousands of files that
Node.js loads one by one, and the image has one bundle, of which a command loads what it needs. That is the 106 MB between 218 and 324
in the table of §3, with the same code, the same Node.js and the same settings. Now CI builds the image, and the test runs its server in a container of 256 MB. Its first
limit there, 256 MB with the pages of files, was wrong too: §3 has the one that holds now.

**The first publishing to a slow store took four minutes, with a false alarm** (2026-12-31). Now 32 files are written at a time, and the next
one begins as soon as one is done: 70 s from the start of the server until all is public, with the same 0.4 s for each call, instead of 249 s. And the server calls a pass
failed when the store has given no answer for two minutes, no longer when the pass as a whole takes that long. A tick goes on
without a pass that is at work, so `/healthz` stays well.

**The emails had hardly any room left on the small machine.** For every person the server read the incident and all 1,103 components again. It
sent about 14 emails a second there at best, in the same ten minutes of updates. Now it reads them once for each edition of the content:
23 a second. A correction made meanwhile is still in the next email (`reads the incident and the components once for everybody, and again after a
change` in `delivery-mail.service.spec.ts`).

**An open outage wrote the page again each minute** (2026-12-31). Its uptime falls by a hundredth in 13 minutes when the component has 90 days
behind it, but nearly every minute when it is young. An outage that goes on is now counted up to the last full quarter of an hour, and
exactly when it is over ([part 2 §8.4](f50-status-page-design-2-v1.md)). Measured with an in-memory store, one component of a week down for
a day; with 1,100 components one hour was measured and multiplied by 24:

| In a day of an outage | 10 components, before | after | 1,100 components, before | after |
|---|---|---|---|---|
| Editions | 1,165 | 97 | 1,248 | 96 |
| Files written | 11,925 | 2,313 | 12,672 | 2,304 |
| Requests to the store | 19,740 | 6,924 | 20,736 | 6,912 |
| Bytes sent | 124 MB | 5.7 MB | 2.4 GB | 0.19 GB |
| Bytes stored at its end | 9.4 MB | 0.9 MB | 0.66 GB | 54 MB |

A quiet day has 1,440 writes and 5,760 requests. **Old models still stay for a day:** a CDN may hand out a `publish.json` that old
(`stale-if-error`), and with it the name of its model; at 96 a day that costs 51 MB at most.
