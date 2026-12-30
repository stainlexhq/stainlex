---
title: Run API monitor checks from several locations and alert once
description: "Run the same stainlex monitor checks from more than one runner, keep one shared history, and page only when enough locations agree a check is failing. No coordinator, and it fails open."
order: 12
group: Monitor guides
---

# Run API monitor checks from several locations and alert once

<!-- 1260 part 2, locations and quorum: every fact below was written from task 1251's report and re-checked against the merged code (feat/m17-monitor-gaps, 2026-12-22, after 1251 and 1252 merged). -->

You can run the same checks from several runners, for example AWS Lambda in one region and Cloudflare Workers, or a CI job and a daemon, so that one runner's outage or one region's network fault is not mistaken for your API being down. Each runner is a **location**. Without more setup every location alerts on its own, so a real outage is reported once per location. With a **quorum**, the locations share one history store and send an alert only when enough of them agree.

Everything is opt-in and runs through a store you own. stainlex has no coordinator and no default store; the locations coordinate through the history bucket or folder you give each of them.

## Name each location

Give every runner an id with `--location <id>` or `STAINLEX_MONITOR_LOCATION` (1 to 32 lower-case letters, digits or hyphens; the flag wins; the default is `default`). A location keeps its own state: each runner has its own state file or bucket, so a check's last result, open incidents and missed-run tracking are per location. Locations must not share a state.

## Share one history store

Point every location's `--history` (or `STAINLEX_MONITOR_HISTORY`) at the **same** store. Records carry the location, and each location replaces only its own summary, so nobody overwrites anybody. `monitor dashboard --history <store>` then shows every location, with one uptime figure per check across locations.

Both quorum and the dashboard read that store, so the store is the only thing the locations share. The store needs a create-only write, which the claims use:

| Store | Claims |
|---|---|
| a folder (one machine) | yes |
| Amazon S3, and R2 or another S3-compatible store through `STAINLEX_MONITOR_S3_ENDPOINT` | yes |
| Google Cloud Storage | yes |
| Cloudflare D1 | yes; re-apply `monitor-d1-schema.sql` once to add the `_stainlex_monitor_claim` table (it is idempotent) |
| Cloudflare R2 through a Worker's binding | no: that location cannot create a claim and alerts alone |

For an S3-compatible endpoint set `STAINLEX_MONITOR_S3_ENDPOINT` to the store's URL, and the key pair `STAINLEX_MONITOR_S3_ACCESS_KEY_ID` and `STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY` when it has keys of its own (both or neither). `STAINLEX_MONITOR_S3_REGION` sets the region; without it the AWS SDK finds one, for example in `AWS_REGION`. The endpoint is yours; there is no default.

## Turn on the quorum

In `monitors/config.yml`:

```yaml
quorum:
  minFailingLocations: 2   # 1 to 19; default 1
```

With the default of `1` nothing changes: each location alerts on its own. With `n` greater than 1, after its own run, each location (and it needs `--history`, else it warns and alerts alone):

1. reads every location's summary from the shared store, once per run;
2. for each check takes its own result and each other location's newest result that is **fresh**: younger than twice the larger of the check's interval and the runner's interval, the missed-run rule;
3. decides **failing** when at least `n` fresh results failed (a skipped check counts as failing), **passing** when fewer than `n` failed and at least one passed, else **unknown**, and does nothing for an unknown check;
4. compares the decision with the check's last **claim** and, for a change, tries to create the next claim. The location whose create succeeds sends the alert to the check's channels. The others record the delivery as `deduplicated`, naming the location that sent it.

A claim is a small object, `history/claims/<check>/<seq>.json`, written create-only: of two locations racing, exactly one wins. Claims alternate `open`, `resolve`, so a resolve is sent only when the quorum no longer sees the check failing: one location recovering cannot close an incident that others still see. PagerDuty uses the same `dedup_key` from every location, so even a duplicate merges into one incident.

A location opens a claim only while its own result is failing and resolves only while its own result is passing, because it writes the message from its own result. The winner keeps the delivery duties: it retries a failed PagerDuty page and repeats Slack on each failing run, as in the [alert channels guide](monitor-alert-channels.md), and nobody else does. A `notify: every-run` message is informational and each location still sends its own, labelled with its location. A missed-run message is not sent under a quorum for a check another location covers.

Each location keeps the newest claim number it has seen (`lastClaimSeq`) in its state and summary, so a steady run costs no extra reads; it lists the claims only when a decision changed or another location's summary has seen a newer one. The newest 10 claims per check are kept when old history is pruned (D1 keeps its rows).

## It fails open

A fault in the coordination never suppresses an alert. If the store cannot be read, a summary is unreadable, the claim write fails for any reason but "it already exists", or the store does not answer within **10 seconds**, the location alerts alone, as with `minFailingLocations: 1`, and the run reports one `Monitor/QuorumUnavailable` Warning naming the checks and the first cause. It never changes the run's exit code. At worst you get a duplicate alert, never a missing one.

## A limitation: the page has one owner

The location that creates a claim owns that page. It is the only one that retries a failed PagerDuty event and repeats Slack on each failing run. If it cannot deliver the page (the provider keeps refusing) or it stops running (its schedule or account died), no other location sends that page again: the claim exists, so the others stay quiet and record `deduplicated`. The owner reports `Monitor/AlertDeliveryFailed` for a delivery it could not make, and your [heartbeat](monitor-heartbeat.md) for that runner is what tells you it stopped. This is a channel or runner fault, not a store fault, so the fail-open rule above does not cover it.

## See it on the dashboard

The check page of the dashboard has an **Incidents across locations** section: each change, the location that sent it, its time and its claim, from the newest 10 claims. It shows nothing when the claims cannot be read, and the summaries' open claim is used instead.

## Cost at several locations

Each run reads one summary per location, plus one claim listing for a check whose decision changed or that is failing. With `--dashboard` on every location, every run also rebuilds the site; see [the history guide](monitor-history-and-dashboard.md#rewrite-the-dashboard-after-every-run).

## See also

- [Keep run history and write a dashboard](monitor-history-and-dashboard.md)
- [Send API monitor alerts](monitor-alert-channels.md)
- [Watch the monitor with a heartbeat](monitor-heartbeat.md)
