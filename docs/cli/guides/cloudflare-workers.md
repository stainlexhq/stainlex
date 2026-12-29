---
title: Cloudflare Workers cron API monitoring guide
description: "Cloudflare Workers cron API monitoring, step by step: bundle checks with stainlex monitor, set up D1, R2 and secrets, deploy with wrangler and verify runs."
order: 5
group: Deploy monitors
---

# Cloudflare Workers cron API monitoring

This guide sets up Cloudflare Workers cron API monitoring with `stainlex monitor`. Your check files are bundled into a Worker, and a Cron Trigger starts it every minute. The Worker runs the checks that are due, keeps their state in a D1 database, writes HTML reports to an R2 bucket and posts a failing check to Slack. It suits checks without scripts, which is most of them.

Why run checks on a serverless runner, and how the three runners compare: [API monitoring on AWS Lambda, Workers and Cloud Run](https://stainlex.dev/api-monitoring-aws-lambda).

**What was run for real.** Every `stainlex` command and output below comes from the released CLI, `@stainlex/cli`, run on 2026-12-15 on Windows. The bundle was also run locally with `wrangler dev` (wrangler 4.173.1), which runs the Worker with a local D1 database and a local R2 bucket: the passing run, the state in D1, the report in R2 and the Slack message below come from that. `wrangler deploy --dry-run` accepted the bundle. Nothing was deployed to a Cloudflare account: those steps follow the file's own instructions and Cloudflare's documentation.

## How the Cloudflare Workers cron job runs

```text
Cron Trigger "* * * * *" (UTC)
        │  scheduled event, every minute
        ▼
Worker "stainlex-monitor" (index.mjs + monitor-data.mjs: your checks, bundled)
  takes the run lease in D1, so two runs never overlap
        │ runs the checks that are due
        ├── your API: the requests in monitors/*.monitor.yml
        ├── Slack: one message when a check fails
        ├── D1 "stainlex-monitor": the state document and the lease (3 row writes a run, 1 more every 15 s of a longer one)
        └── R2 "stainlex-monitor-reports": reports/<time>.html, the newest 20 kept
```

A check's own `schedule` still decides when it runs: an hourly check runs once an hour.

## Before you start

- A Cloudflare account on the **Workers Paid** plan. A cron run gets 10 ms of CPU on Workers Free and 30 seconds by default on Paid ([Cloudflare: Workers limits](https://developers.cloudflare.com/workers/platform/limits/), 2026-12-15); the checks do not finish in 10 ms.
- Node.js 24 or later, to run `npx @stainlex/cli` and `npx wrangler`.
- Checks **without scripts**. Workers has no Deno, so `scripts.before` and `scripts.after` cannot run there. Checks with scripts belong on [AWS Lambda](aws-lambda.md), [Google Cloud Run](gcp-cloud-run.md) or CI.

## Step 1: get checks without scripts

The [example checks](monitors/) of the other guides use scripts, and `bundle` refuses them, listing each one:

```sh
$ npx --yes @stainlex/cli monitor bundle --target cloudflare-workers
error Monitor/BundleScriptUnsupported monitors/booking-lifecycle.monitor.yml:30:7 steps[1].scripts.before
  monitors/booking-lifecycle.monitor.yml: step 2 ("create booking") has a before script, which cloudflare-workers cannot run: it has no Deno. Remove the script, or bundle the check for aws-lambda.
error Monitor/BundleScriptUnsupported monitors/booking-lifecycle.monitor.yml:58:7 steps[2].scripts.after
  monitors/booking-lifecycle.monitor.yml: step 3 ("read booking back") has a after script, which cloudflare-workers cannot run: it has no Deno. Remove the script, or bundle the check for aws-lambda.
error Monitor/BundleScriptUnsupported monitors/httpbin-features.monitor.yml:24:7 steps[1].scripts.before
  monitors/httpbin-features.monitor.yml: step 2 ("query + custom headers echoed") has a before script, which cloudflare-workers cannot run: it has no Deno. Remove the script, or bundle the check for aws-lambda.
error Monitor/BundleScriptUnsupported monitors/httpbin-features.monitor.yml:77:7 steps[5].scripts.after
  monitors/httpbin-features.monitor.yml: step 6 ("response headers and size") has a after script, which cloudflare-workers cannot run: it has no Deno. Remove the script, or bundle the check for aws-lambda.
error Monitor/BundleScriptUnsupported monitors/posts-contract.monitor.yml:20:7 steps[0].scripts.after
  monitors/posts-contract.monitor.yml: step 1 ("list posts for a user") has a after script, which cloudflare-workers cannot run: it has no Deno. Remove the script, or bundle the check for aws-lambda.
```

This guide uses the [Workers example checks](monitors-workers/) instead: copy the four files into `monitors/`. They are the same checks with the scripts removed, and `httpbin-features` left out:

- `booking-lifecycle` no longer computes a run id and dates in a before-script. They are check variables:

  ```yaml
  variables:
    firstName: Stainlex
    runId: workers-run
    checkin: '2027-01-10'
    checkout: '2027-01-13'
  ```

  Its after-script, which compared the dates and the response's keys, is gone too. It still logs in with `use: booker-auth`, chains the booking id from step to step, and posts to Slack on failure.
- `posts-contract` keeps its JSON array assertions and drops the script that counted the posts.

Run them once on your machine first (the booking values are restful-booker's public demo login):

```sh
$ export BOOKER_USERNAME=admin BOOKER_PASSWORD=password123
$ stainlex monitor run --dir monitors --no-notify
PASS booker-auth (734 ms)
PASS booking-lifecycle (4759 ms)
PASS posts-contract (695 ms)
3 of 3 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed
```

## Step 2: bundle the checks for Cloudflare Workers

```sh
$ npx --yes @stainlex/cli monitor bundle --target cloudflare-workers
Wrote dist/monitor-cloudflare-workers/bundle-summary.json
Wrote dist/monitor-cloudflare-workers/index.mjs
Wrote dist/monitor-cloudflare-workers/monitor-data.mjs
Bundled 3 checks (12 steps, 0 scripts, 3 validators) for cloudflare-workers: 4 files, 0.6 MiB unzipped; one run makes at most 117 outbound requests.
```

- `index.mjs` is the Worker; `monitor-data.mjs` holds your checks, compiled.
- 0.6 MiB is far under Workers' 64 MiB limit; `bundle` refuses a bigger one with `Monitor/BundleTooLarge`.
- "at most 117 outbound requests" is the worst case of one run, retries included. Workers Paid allows 10,000 subrequests a run.

`bundle` writes only into an absent or empty directory, so run it before `init`.

## Step 3: generate wrangler.toml and the D1 schema

```sh
$ npx --yes @stainlex/cli monitor init --target cloudflare-workers --output dist/monitor-cloudflare-workers
Wrote dist/monitor-cloudflare-workers/wrangler.toml
Wrote dist/monitor-cloudflare-workers/monitor-d1-schema.sql
```

`--output` puts both files beside `index.mjs`. `init` never overwrites a file.

## Step 4: read the generated files

`dist/monitor-cloudflare-workers/wrangler.toml` as `init` wrote it, without its 32-line header comment. The header lists the deploy commands of step 6, one `wrangler secret put` per secret name, the Workers Paid requirement, and the provider facts stainlex has not pinned to a Cloudflare page:

```toml
name = "stainlex-monitor"
main = "index.mjs"
compatibility_date = "2025-09-01"

[triggers]
crons = ["* * * * *"]

[limits]
cpu_ms = 30000

[[d1_databases]]
binding = "STAINLEX_MONITOR_DB"
database_name = "stainlex-monitor"
database_id = "REPLACE-WITH-THE-ID-FROM-D1-CREATE" # replace with the id `wrangler d1 create` printed

[[r2_buckets]]
binding = "STAINLEX_MONITOR_REPORT_BUCKET"
bucket_name = "stainlex-monitor-reports"

[vars]
# The reports bucket's name, which the Slack card shows in a failed run's report path. Keep it equal to `bucket_name` above; removed, the card names the binding instead.
STAINLEX_MONITOR_REPORT_BUCKET_NAME = "stainlex-monitor-reports"
# STAINLEX_MONITOR_ENVIRONMENT = "production" # Uncomment to run every check against this one named environment, as `--env` does on the CLI; left unset, each check uses its own.
```

- **`[triggers] crons = ["* * * * *"]`.** The Cron Trigger: every minute, in UTC.
- **`[limits] cpu_ms = 30000`.** 30 seconds of CPU a run. Waiting on your API does not count as CPU time.
- **`[[d1_databases]]`.** The state and the run lease. You replace `database_id` in step 5.
- **`[[r2_buckets]]` and `STAINLEX_MONITOR_REPORT_BUCKET_NAME`.** Where reports go, and the bucket name the Slack message shows.
- **The secret names in the header.** One `wrangler secret put` per `{{env.NAME}}` in your checks: `BOOKER_PASSWORD`, `BOOKER_USERNAME` and `SLACK_WEBHOOK_URL` here. No value is written in the file.

`dist/monitor-cloudflare-workers/monitor-d1-schema.sql`, without its 12-line header comment. The header says the file is safe to apply again, and that each run writes 3 rows: the lease taken, the state replaced, the lease given back. A run longer than 15 seconds replaces the state again, at most every 15 seconds:

```sql
CREATE TABLE IF NOT EXISTS _stainlex_monitor_state (
  id TEXT PRIMARY KEY,
  document TEXT NOT NULL,
  updatedAt INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS _stainlex_monitor_lease (
  id TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  expiresAt INTEGER NOT NULL
);

INSERT OR IGNORE INTO _stainlex_monitor_lease (id, holder, expiresAt) VALUES ('run', '', 0);
```

The local run below wrote and replaced the state row with that upsert, against wrangler's local D1.

## Step 5: try the Worker locally first

Wrangler can run the Worker with a local D1 database and a local R2 bucket, without an account. From `dist/monitor-cloudflare-workers`, apply the schema to the local database and put the secrets in a `.dev.vars` file:

```sh
npx wrangler d1 execute stainlex-monitor --local --file monitor-d1-schema.sql
```

```text
BOOKER_USERNAME=admin
BOOKER_PASSWORD=password123
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...
```

Start it with the scheduled-event route turned on, then fire the cron by hand:

```sh
npx wrangler dev --test-scheduled
curl "http://127.0.0.1:8787/__scheduled?cron=*+*+*+*+*"
```

Wrangler lists the Worker's bindings when it starts. This is that list from the run, then the answer to the request. (The run used another port and kept wrangler's local data in a short folder: on Windows, wrangler's local D1 failed with "internal error" under the long temporary path the run started in.)

```text
env.STAINLEX_MONITOR_DB (stainlex-monitor)                                D1 Database               local
env.STAINLEX_MONITOR_REPORT_BUCKET (stainlex-monitor-reports)             R2 Bucket                 local
env.STAINLEX_MONITOR_REPORT_BUCKET_NAME ("stainlex-monitor-reports")      Environment Variable      local
env.BOOKER_USERNAME ("(hidden)")                                          Secret                    local
env.BOOKER_PASSWORD ("(hidden)")                                          Secret                    local
env.SLACK_WEBHOOK_URL ("(hidden)")                                        Secret                    local
```

```text
Ran scheduled event
```

The state the run left in the local D1 database:

```sh
npx wrangler d1 execute stainlex-monitor --local --command "SELECT document FROM _stainlex_monitor_state"
```

```json
{
  "schemaVersion": 1,
  "checks": [
    {
      "name": "booking-lifecycle",
      "lastRunAt": "2026-12-15T16:19:49.318Z",
      "lastStatus": "passed",
      "consecutiveFailures": 0,
      "failingSince": null,
      "scheduleIntervalMs": 300000
    },
    {
      "name": "posts-contract",
      "lastRunAt": "2026-12-15T16:19:49.318Z",
      "lastStatus": "passed",
      "consecutiveFailures": 0,
      "failingSince": null,
      "scheduleIntervalMs": 3600000
    }
  ]
}
```

And the local R2 bucket held one report, `reports/2026-12-15T16-19-49.299Z.html`, 2,905 bytes.

## Step 6: deploy to Cloudflare

From `dist/monitor-cloudflare-workers`, signed in with `npx wrangler login`, run the commands listed in the header comment of `wrangler.toml` ([Cloudflare: D1 commands](https://developers.cloudflare.com/workers/wrangler/commands/d1/), [R2 commands](https://developers.cloudflare.com/workers/wrangler/commands/r2/)):

```sh
npx wrangler d1 create stainlex-monitor
```

Copy the database id it prints into `database_id` in `wrangler.toml`. Then:

```sh
npx wrangler r2 bucket create stainlex-monitor-reports
npx wrangler d1 execute stainlex-monitor --remote --file monitor-d1-schema.sql
npx wrangler deploy
```

`wrangler deploy --dry-run` reported the size of this upload as:

```text
Total Upload: 697.48 KiB / gzip: 145.73 KiB
```

The secrets can be set only once the Worker exists, so set them after the first deploy. Each command asks for the value:

```sh
npx wrangler secret put BOOKER_PASSWORD
npx wrangler secret put BOOKER_USERNAME
npx wrangler secret put SLACK_WEBHOOK_URL
```

Until the secrets are set, the checks that use them are skipped. A change to a Cron Trigger can take up to 15 minutes to reach Cloudflare's network, and fires can be missed until then ([Cloudflare: Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)). The first run after a redeploy may report those missed runs once.

## Step 7: check that it runs

- **Cron events.** In the Cloudflare dashboard, open **Workers & Pages**, select the Worker, then **Settings**, and under **Trigger Events** select **View events**. It keeps the 100 most recent invocations.
- **Live logs.** `npx wrangler tail` streams the Worker's logs and exceptions.
- **State and reports.** The same state query as in step 5, against the deployed database, and a report copied from R2 by its key (the Slack message names it):

```sh
npx wrangler d1 execute stainlex-monitor --remote --command "SELECT document FROM _stainlex_monitor_state"
npx wrangler r2 object get stainlex-monitor-reports/reports/<time>.html --remote --file report.html
```

## Step 8: what a failed check looks like

The failure below was produced locally: `BOOKER_PASSWORD` set to a wrong value in `.dev.vars`, the state row deleted so every check was due, and the Slack webhook pointed at a local server that printed what it received:

```json
{
  "text": "Monitor run completed. Full report saved at r2://stainlex-monitor-reports/reports/2026-12-15T16-20-30.128Z.html.",
  "attachments": [
    {
      "color": "#D93F0B",
      "title": "monitor: booking-lifecycle",
      "text": "*booking-lifecycle* failed at step 1 of 9: booker-auth / create auth token (attempt 2 of 2)\n• assertion: extract token: no value at $.token\n• `json $.token notEmpty`: expected `notEmpty`, got `missing`\n• Response: 200 in 236 ms\n```\n{\"reason\":\"Bad credentials\"}\n```",
      "fields": [
        { "title": "Status", "value": "Failed", "short": true },
        { "title": "Requests executed", "value": "1", "short": true },
        { "title": "Environment", "value": "demo", "short": true },
        { "title": "Assertions passed", "value": "2 of 3", "short": true },
        { "title": "Runner", "value": "Cloudflare Workers", "short": true },
        { "title": "Scripts passed", "value": "0 of 0", "short": true },
        { "title": "Total response time (ms)", "value": "236", "short": true },
        { "title": "Schema checks", "value": "0 of 0", "short": true }
      ],
      "mrkdwn_in": ["text"]
    }
  ]
}
```

- "attempt 2 of 2" is the check's `retries: 1`.
- The report path is `r2://` plus the bucket name from `STAINLEX_MONITOR_REPORT_BUCKET_NAME`. It is not a public link: open it from your own account.
- The password appears nowhere. stainlex hides the value of every `{{env.NAME}}` it reads.
- `wrangler dev` printed nothing for the failure. Slack is the alert; the scheduled event itself succeeded.

## Limits and cost of Workers cron monitoring

- **Four checks at once.** A Worker may have six requests waiting for an answer ([Cloudflare: Workers limits](https://developers.cloudflare.com/workers/platform/limits/)), so the runner starts four checks at a time and the rest wait for their turn.
- **Fifteen minutes a run.** Cloudflare stops a cron run after 15 minutes ([Cloudflare: Workers limits](https://developers.cloudflare.com/workers/platform/limits/)). A run stops its checks after 13 minutes and 5 seconds, so it has time to alert and to write. The checks it did not reach are `notRun`: no failure, no alert, and due again on the next run, which starts with the checks that have waited longest.
- **Workers Paid only.** The CPU limit for a cron run is 10 ms on Free. Paid gives 30 seconds by default for intervals under an hour ([Cloudflare: Workers limits](https://developers.cloudflare.com/workers/platform/limits/), 2026-12-15).
- **No scripts.** Move checks with scripts to [AWS Lambda](aws-lambda.md) or [Google Cloud Run](gcp-cloud-run.md), or rewrite them with assertions and variables as above.
- **Cost.** One run a minute is at most 44,640 runs in a 31-day month and 3 D1 row writes a run. A run longer than 15 seconds also stores its finished checks every 15 seconds, one row each time, or five with a small history in D1. The costs section of the [off-production guide](../../agents/monitor-off-production-cloud.md) sets that against the Workers Paid price and the D1 and R2 free allowances, with sources. Read Cloudflare's pricing pages before you rely on a figure.
- **Silence alerts nobody.** If the Cron Trigger or the account stops, nothing runs and nothing is sent. Add a daily heartbeat check.

## Tear down

```sh
npx wrangler delete
npx wrangler d1 delete stainlex-monitor
npx wrangler r2 bucket delete stainlex-monitor-reports
```

`wrangler delete` removes the Worker and its Cron Trigger. If the D1 database or the R2 bucket is still there, the next two commands delete them; delete the reports first if `r2 bucket delete` refuses a bucket that is not empty. To pause instead, set `crons = []` in `wrangler.toml` and deploy: an empty list removes every Cron Trigger.

## FAQ

### How do I run a Cloudflare Worker on a schedule?

Add a Cron Trigger: `crons = ["* * * * *"]` under `[triggers]` in `wrangler.toml`, then `wrangler deploy`. The generated `wrangler.toml` has it already.

### Can Cloudflare Workers cron triggers run every minute?

Yes. One minute is the shortest Cron Trigger interval, and the generated file uses it. Cron Triggers run in UTC.

### Does API monitoring on Workers need the paid plan?

Yes. A cron run on Workers Free gets 10 ms of CPU, too little to parse and run the checks.

### How do I test a Cloudflare Workers cron trigger locally?

Run `wrangler dev --test-scheduled`, then request `/__scheduled?cron=*+*+*+*+*` on the local server. Use the local D1 database and a `.dev.vars` file, as in step 5.

### Why does monitor bundle refuse my check?

`Monitor/BundleScriptUnsupported` means the check has a script, which Workers cannot run. Remove the script or bundle the check for AWS Lambda.

## See also

- [`stainlex monitor bundle`](../commands/monitor-bundle.md) and [`stainlex monitor init`](../commands/monitor-init.md)
- [API monitoring with EventBridge Scheduler and AWS Lambda](aws-lambda.md)
- [Run your monitor off your production cloud](../../agents/monitor-off-production-cloud.md)
