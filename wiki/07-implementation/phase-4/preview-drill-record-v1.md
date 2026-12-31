---
title: The outage drill for Preview, its record (v1)
version: 1
status: held 2026-12-30 in a short version, passed; not signed
milestone: M24
---

# The outage drill for Preview, its record (v1)

This page says how the [outage drill](preview-drill-v1.md) (task 1778, gate G2) of the **stainlex status page**
([F50](../../02-spec/f50-status-page.md)) went, and what it found. Stainlex is an open-source SDK generator; the status page tells the readers of a team
what is broken. What was tried right before it is on [the preparation](preview-drill-preparation-v1.md).

## 1. What was real, and what was not

The drill was held on **2026-12-30 from 15:41 to 16:33 IST, in a short version, and every step passed.** The boxes of [the script](preview-drill-v1.md) have the times. They are
from the clock of the laptop; the clock of the server was 12 seconds ahead of it.

- **What a person did:** the user signed in with GitHub, got the alert on the phone, published there, and saw the open page change by itself,
  also while the server was off. They also had the mails that publishing failed and that it worked again.
- **What an agent did:** everything else. So **nobody who does not know the product wrote under pressure.** That remains to be tried.
- **What was milder than the script:** the key of the store was replaced by a wrong one, not revoked. GitHub's return was made up, and was not the user's
  own sign-in. The backup was about an hour old when it was put back, not a day. The address of the server was kept fixed.
- **The machines:** the page in Cloudflare R2 behind its CDN; the admin on a Google Cloud e2-micro (1 GB of memory), which was really stopped and started.
- **The page answered 340 of 340 requests** from 15:51 to 16:21: its front page and its history, every ten seconds. The count ended before the server
  was lost in step 9.

## 2. What surprised us

| Surprise | Step | Task, or line in the runbook |
|---|---|---|
| With the cache rule of our guide alone, Cloudflare told browsers to keep the page for four hours in place of 30 seconds. `status init` warned of it | Preparation, 4 | Corrected in the [hosting guide](../../../docs/cli/guides/status-page-hosting.md#cloudflare-r2) and in A6: Browser TTL, respect the origin |
| Cloudflare kept "not found" too. Most likely that is why the first new incident reached its reader after 182 s | Preparation, 10 | Corrected in the same places: Edge TTL, bypass the cache without a header |
| The API said "This maintenance was cancelled." twice in one text | 6 | Fixed with a test in `adacf6f46`, after the drill |
| After a restore, the time of the last change on the page moves to the time of the restore, though no text changed | 9 | Open, small, for later |
| The doctor says that nobody has rehearsed writing without the admin, although it was done for real | 10 | Open, small, for later |

## 3. The lines of `drill.log`

They end at 16:03:04, so all later times are from the notes of the agent:

```text
15:36:33  front page: HTTP 200
15:36:33  headline: All systems operational | Drill status
15:40:24  headline: Written after the backup | Drill status
15:40:55  headline: All systems operational | Drill status
15:45:02  headline: Website: major outage | Drill status
15:49:40  events: "Router swap" is new
16:00:20  live.json: more than ten minutes old: readers see "This page may be out of date."
16:03:04  headline: Website and one more component are affected | Drill status
16:03:04  events: "Payments are slow" and "Search is slow" are new
16:03:04  live.json: fresh, written by a command without the admin
```

`docker compose logs` of the admin was saved only at the end. It holds two lines, from after the restore of step 9, since each new container begins a new log.

## 4. What was deleted

The machine, its address, its firewall rule, the DNS record, the two rules and the three buckets, on the same day. In the
[clean-up](preview-drill-v1.md#4-clean-up-so-that-nothing-costs-money) a box is empty where nobody told this page that it was done.

## 5. What was tried before

**What was tried before the drill, on 2026-12-30, on one machine** with a store in memory, in the order of the script: the draft came 2 minutes 39 seconds after the
shop was stopped; "may be out of date" after 10 minutes 0 seconds; a command without the admin took 3 to 12 seconds, and two at the same moment were both
published. The files of [the preparation, §2](preview-drill-preparation-v1.md#2-the-files), were tried in real containers, but for the monitor's image, the mail and the sign-in. **No step had been tried at
Cloudflare, DigitalOcean, Google or GitHub then.** The names of their menus in the script come from their documentation, and may differ.
