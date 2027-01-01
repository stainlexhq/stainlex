---
title: Run your monitor off your production cloud
---
# Run your monitor off your production cloud

A monitor that lives in the same cloud account as production goes down with it. When that account is suspended, a
region is out or a deploy deletes the wrong stack, the checks stop at the moment you need them, and **nothing is
sent**: stainlex cannot alert on its own silence. The fix is to run the monitor somewhere else. `stainlex monitor` can
run the same check files on **AWS Lambda**, **Cloudflare Workers** or **GCP Cloud Run**, so you can put it on a
provider that does not host your product.

This page is for a person or an agent. It assumes you have check files (see the [agent guide](monitor.md); the short command reference is
[serverless runners](monitor-serverless.md)) and your own
account on the provider you pick.

**Sources.** Every provider figure here cites a section of the
[M16 design](../../wiki/07-implementation/phase-3/m16-serverless-runners-design-v1.md) (written `design §n`) or a row
of [raw 12](../../wiki/99-method/raw/12-serverless-runner-facts.md) (written `raw 12 Gn`), which holds each provider
page's URL and its retrieval date, 2026-12-12; or it says **UNCONFIRMED**. Provider prices and limits change: read the
provider's own page before you rely on a figure.

## 1. What stainlex does and does not do

stainlex writes files. **You run every deploy command**, in your own account, with your own credentials. stainlex never
deploys, never hosts a runner and never phones home (design §11). A run sends requests only to the hosts your checks
name, to your Slack webhook, and to a state and report store in your own account.

| Command | What it writes |
|---|---|
| `stainlex monitor bundle --target aws-lambda` | A directory to upload: `function/`, and `layer/` when a check has a script. |
| `stainlex monitor bundle --target cloudflare-workers` | A directory with the Worker script, `index.mjs`. |
| `stainlex monitor init --target <target>` | The deploy files for that target, never over a file (`Monitor/InitTargetExists`). |
| `stainlex monitor serve` | Not a file: the process the Cloud Run image runs, answering `POST /run`. |

`--target` is `aws-lambda`, `cloudflare-workers` or `gcp-cloud-run` here (`github` and `gitlab` write a CI workflow;
`--ci` is an alias of `--target`). `bundle` is for Lambda and Workers; Cloud Run needs no bundle, because its image
already holds the CLI (design §6).

## 2. Choose a runner

| | AWS Lambda | Cloudflare Workers | GCP Cloud Run |
|---|---|---|---|
| Scheduler | EventBridge Scheduler, one run a minute (design §4) | Cron Trigger, `* * * * *` in UTC (design §4; the one-minute floor is UNCONFIRMED) | Cloud Scheduler, every minute (design §4) |
| Scripts | yes, in a Deno layer (design §4) | **no**: the bundle refuses them (design §4) | yes, Deno in the image (design §4) |
| Where state and reports live | one S3 bucket (design §4) | one D1 database and one R2 bucket (design §4) | one Cloud Storage bucket (design §4) |
| Stops two runs overlapping | reserved concurrency 1 (design §9) | a lease row in D1 (design §9) | max instances 1, one request at a time (design §9) |
| Secrets | masked SAM parameters, held as function variables (design §4) | `wrangler secret put NAME` (design §4) | Secret Manager (design §4) |
| Plan needed | any account (design §4) | Workers Paid: 30 s of CPU a run (raw 12 G11) | any project with billing (design §4) |

How to choose:

- **Need scripts** (imported Runscope scripts, for one): Lambda or Cloud Run. Workers cannot run them.
- **Want the cheapest, simplest** deploy and have no scripts: Workers.
- **Already on Google Cloud, or want a plain container:** Cloud Run.
- **Production runs on AWS?** Do not pick Lambda, or the point is lost. Pick another provider than the one that hosts
  production.

A run is one pass over the due checks, every minute. A check's own `every` or `cron` still decides whether it is due,
so nothing runs more often than once a minute (design §4). A run that outlasts its minute makes the next fire a missed
run: split checks across two runners or lengthen schedules (design §13). `monitor bundle` prints the step count and the
worst-case number of outbound requests one run can make, so you can see this before you deploy (design §6).

## 3. Costs

One run a minute is 1,440 runs a day and at most 44,640 in a 31-day month (design §4). These are the allowances the
design weighs it against, **not a quote**: prices differ by region and change.

| Runner | Within the free tier while | Source |
|---|---|---|
| Lambda | The 1 million free requests and 400,000 GB-s a month cover it; the average run may use about 9 GB-s, about 17.9 s at 512 MB. | design §13.5; raw 12 G21 |
| Lambda, S3 | A GET request is $0.0004 per 1,000 in US East. The price of a PUT is UNCONFIRMED. | raw 12 G22 |
| Lambda, free tier wording | Whether 1 million requests is always free or a new-account allowance is UNCONFIRMED. | raw 12 G21 |
| EventBridge Scheduler | 14 million free invocations a month. | design §3 |
| Workers | Workers Paid is $5 a month. | design §3 |
| Workers, D1 | At most 3 rows written a run of up to 15 seconds, about 4,320 a day, against 100,000 free a day. | design §13.4 |
| Workers, R2 | 10 GB-month, 1 million Class A and 10 million Class B requests a month free; Class A is $4.50 per million. | raw 12 G9 |
| Cloud Run | 2 million requests, 180,000 vCPU-seconds and 360,000 GiB-seconds a month free. | design §3 |
| Cloud Run, per run | 180,000 vCPU-seconds over 44,640 runs leaves about 4.0 vCPU-seconds a run, the limit that binds. | design §13.6 |
| Cloud Scheduler | The first 3 jobs of a billing account are free, then $0.10 per job per 31 days. | design §3 |
| Cloud Storage | Class A is $0.005 per 1,000 operations and Class B $0.0004 per 1,000; 5,000 Class A and 50,000 Class B a month are free. | raw 12 G22 |

- **Cloud Run bills the cold start.** Under request-based billing, which is the default, CPU is billed while an
  instance handles a request, and also while it starts and shuts down; idle time between requests is not billed
  (raw 12 G20, 2026-12-12). A cold start therefore counts toward the vCPU-seconds above. How large a cold start is
  depends on your image and is UNCONFIRMED (raw 12 G20). The free-tier figures above were not re-read on the live
  pricing page (raw 12 G20).
- **Long runs write more.** A run longer than 15 seconds stores its finished checks at most every 15 seconds, and only
  when another check has finished; a shorter run writes once, as in the table. Each time is one write of the state, and
  with a history also one each of the run record, the summary, the daily file and the status feed, which D1 does not keep.
  Under a limit of 300 seconds that is at most 12 times a run: 12 writes, or 60 with a history (48 in D1). Runs that go on all day store at most 5,760 times a day, 178,560 in a 31-day month (counted from the limits of design §13.4 and §13.5):

  | Store | At most, for runs that go on all day |
  |---|---|
  | S3 or Cloud Storage | 178,560 writes a month, or 892,800 with a history, which is about $4.46 at Cloud Storage's price (raw 12 G22) |
  | R2, for the history | 714,240 Class A a month, inside the free 1 million (raw 12 G9) |
  | D1, for the state | 5,760 rows a day (design §13.4) |
  | D1, for the state and the history | 34,560 rows a day for up to 200 checks with a summary of one chunk (3 rows, 2 for each chunk of 90,000 bytes and 1 for each 200 checks of the day, each time) |

- **The status feed** adds, with a history outside D1, one read a run and one write each time the run writes. For one run a
  minute of up to 15 seconds that is 44,640 reads and 44,640 writes a month: about $0.24 at Cloud Storage's price (raw 12 G22).
- **The daily files** add as much again: one read a run and one write each time the run writes, about $0.24 (raw 12 G22). A run reads once
  more when another run of its location wrote in between.
- **The first runs after 0.4** move the days the summary holds into daily files: at most 10 reads and 10 writes more a run,
  three runs for 30 days.
- **The state grows with outages.** It keeps the newest 500, about 180 bytes each: about 90 KB, on top of about 210 bytes a
  check. D1 keeps it as one bound value, and a value may be 2 MB. That D1's limit of 100 KB a statement does not count bound
  values follows from its page and is UNCONFIRMED on a real database.
- **Reports add requests.** Every run writes an HTML report and keeps the newest 20 per runner: one write, one list and
  at most one delete a run (design §10, §13.8). Their object prices are in the Cloud Storage and R2 rows above.
- **Workers CPU.** The cron limit is 30 s of CPU on Paid, and waiting on the network does not count (raw 12 G11). One
  run of 100 checks measured **124 to 187 ms of CPU in Node**, measured by stainlex's Workers acceptance test on a
  developer laptop, 2026-12-12; the [M16 proof page](../../wiki/07-implementation/phase-3/m16-serverless-runners-proof-v1.md)
  records it. That is a stainlex measurement in Node, **not** a provider figure or a Workers one:
  Workers' timers do not advance during CPU-only work (raw 12 G12), so measure on Workers before you rely on it.
- **Workers Free is not supported.** Its 10 ms of CPU a run cannot parse and run a check file (raw 12 G11).

## 4. Common to every runner

- **Secrets.** `init --target` reads your checks and lists each `{{env.NAME}}` and Slack webhook as a secret slot. It
  never writes a value (design §7). Give each its value yourself, in the provider's secret store, under the same name.
- **One environment per deploy.** `STAINLEX_MONITOR_ENVIRONMENT` is optional. When set, every check in that deploy runs in the
  one named environment, the same as `--environment` on the command line. Each deploy file lists it, commented out.
- **Base URLs.** An environment's `baseUrl` in `monitors/environments.yml` may read `{{env.X}}`, and no other template
  (`packages/monitor/src/services/check-preflight.service.ts`, `resolveBaseUrl`). `init --target` lists it with the secret
  slots, so each deploy can have its own address. Or write the URLs out and select one with `STAINLEX_MONITOR_ENVIRONMENT`.
- **What the bundle refuses.** `monitor bundle` stops, and writes nothing, when a check file holds a literal secret
  (`Monitor/LiteralSecret`), when a check needs the SDK model in its own environment (a `call:` step, `matchesSchema`,
  or a base URL only the spec gives) and the model cannot be built (`Monitor/ApiModelUnavailable`), or when the bundle
  is over the size cap: 250 MB unzipped on Lambda (AWS's published limit, which stainlex checks as 262,144,000 bytes;
  raw 12 G4), 64 MiB on Workers (raw 12 G11). The size one is `Monitor/BundleTooLarge`. These stop a bad deploy before you make it.
- **Reports.** "View full run" is not a public link. The Slack card names where the report was saved, as
  `s3://BUCKET/reports/TIME.html`, `r2://BUCKET/reports/TIME.html` or `gs://BUCKET/reports/TIME.html` (design §10), and
  you open it with your own console access.

## 5. AWS Lambda

```sh
stainlex monitor bundle --target aws-lambda
stainlex monitor init --target aws-lambda --output dist/monitor-aws-lambda
```

The bundle lands in `dist/monitor-aws-lambda/` by default, and `--output` puts `template.yaml` beside its `function/`
directory. Then, with your own AWS credentials:

```sh
sam validate --template-file dist/monitor-aws-lambda/template.yaml
sam deploy --guided --template-file dist/monitor-aws-lambda/template.yaml
```

Run `sam validate` before you deploy. `sam deploy --guided` asks for one value per environment name.

- **Scripts need a Linux x64 Deno layer.** `monitor bundle` refuses a Deno that is not Linux x86-64
  (`Monitor/BundleScriptUnsupported`). Run `stainlex monitor setup --platform linux-x64` first: it fetches the Linux x64 Deno
  for the layer, so you can bundle from any machine. With no scripts, delete
  the `Layers` block, the `DenoLayer` resource and the `STAINLEX_TOOLCHAIN_DENO` variable from `template.yaml`.
- **No run lease.** Overlap is guarded three ways instead: reserved concurrency 1, no retries, and dropping late fires.
  Lambda re-queues a throttled asynchronous call for up to 6 hours unless its retries are lowered (raw 12 G2), so the
  template sets no retries and an event age of 60 seconds. What a throttled call returns is UNCONFIRMED (raw 12 G1).
  A dropped fire is a missed run, which the next run reports (design §9).
- **Secrets.** Each environment name is a masked SAM parameter mapped to a function variable. Masking is UNCONFIRMED
  (raw 12 G6), and the value is still stored in the function's environment, so anyone who can read the function's
  configuration can read it. A parameter may instead hold a Secrets Manager reference, `{{resolve:secretsmanager:...}}`
  (raw 12 G6).
- **AWS credentials are in the environment.** The function's own AWS credential variables are present in its
  environment, as on any Lambda. Your checks read only the variables they reference with `{{env.NAME}}`, and those
  values are hidden in Slack and in reports. Do not write a check that echoes the whole environment.
- **Size and time.** The function and its layers may not exceed 250 MB unzipped (262,144,000 bytes as stainlex checks it), and a function may run up to 1,800
  seconds (raw 12 G4). The template uses 512 MB and a 300 second timeout. A run stops
  its checks after 185 seconds and its alerts after 245, so it always has time to alert and to write its state. A check it
  did not reach is `notRun`. Keep the timeout at 300: a lower one kills the run before it has written.

## 6. Cloudflare Workers

```sh
stainlex monitor bundle --target cloudflare-workers
stainlex monitor init --target cloudflare-workers --output dist/monitor-cloudflare-workers
```

This writes `wrangler.toml` and `monitor-d1-schema.sql` beside `index.mjs`. Then, from that directory, with your own
Cloudflare account on **Workers Paid**:

```sh
wrangler d1 create stainlex-monitor
wrangler r2 bucket create stainlex-monitor-reports
wrangler d1 execute stainlex-monitor --remote --file monitor-d1-schema.sql
wrangler deploy
wrangler secret put SLACK_WEBHOOK_URL
```

Copy the database id that `d1 create` prints into `database_id` in `wrangler.toml`. Put one `wrangler secret put NAME`
for each environment name; the Worker exists only after the first `wrangler deploy`, so set secrets after it. The exact
spellings of these commands are UNCONFIRMED against the provider's pages (raw 12 G13): the file's header is the
reference. Replace `SLACK_WEBHOOK_URL` with your own names.

- **Needs Workers Paid.** A cron run has 30 s of CPU on Paid and 10 ms on Free (raw 12 G11), and `wrangler.toml` sets
  `cpu_ms = 30000`.
- **No scripts.** Workers cannot run a Deno script. `monitor bundle` refuses a check with one
  (`Monitor/BundleScriptUnsupported`) and writes nothing. Use Lambda or Cloud Run for those checks.
- **Reports bucket name.** `STAINLEX_MONITOR_REPORT_BUCKET_NAME` in `wrangler.toml` names the real R2 bucket, so the Slack card shows
  `r2://stainlex-monitor-reports/...` and not the binding's name. Keep it equal to `bucket_name`.
- **Subrequests.** A Worker may make 10,000 outbound requests a run on Paid and 50 on Free (raw 12 G11); compare it
  with the worst case the bundle prints.
- **Overlap.** A run takes a lease row in D1; one that cannot get it does nothing and raises `Monitor/RunLeaseHeld`,
  which is a warning (design §9).
- **A redeploy can miss fires.** A Cron Trigger change takes up to 15 minutes to take effect and fires are missed until
  then (design §3, §12). The first run after a redeploy may report missed runs once.
- **Size.** The uncompressed script may be 64 MiB (raw 12 G11).

## 7. GCP Cloud Run

Cloud Run runs a container, so there is no bundle. The stainlex monitor image is published as
`ghcr.io/stainlexhq/stainlex-monitor:latest`; you do not build it. The generated `Dockerfile.cloud-run` starts from
that image and adds your `monitors/` directory, and `deploy-cloud-run.sh` builds that small image and pushes it. Write
the deploy files next to your `monitors/` directory:

```sh
stainlex monitor init --target gcp-cloud-run
```

This writes `service.yaml`, `deploy-cloud-run.sh` and `Dockerfile.cloud-run`. The Dockerfile starts from the published image and copies your checks in. Its entry point is
`stainlex monitor serve`, which answers `POST /run` by running the due checks once (design §8):

```sh
stainlex monitor serve --state gs://BUCKET/monitor-state.json --report-prefix gs://BUCKET/reports
```

Edit the `STAINLEX_MONITOR_DEPLOY_*` values at the top of `deploy-cloud-run.sh` (project, region, bucket, names), export each
environment name as a variable holding its value, and run the script with your own `gcloud` login:

```sh
bash deploy-cloud-run.sh
```

- **The service is private.** Nobody but one service account may call it. Cloud Scheduler calls it every minute with an
  OIDC token (raw 12 G19); Cloud Run checks the token, and `monitor serve` does not.
- **Keep Cloud Scheduler retries at 0.** `monitor serve` answers 500 when a run fails, and a retry would run the failed
  checks again at once and report them twice. The script sets `--max-retry-attempts=0`, which is also the default
  (raw 12 G19).
- **Max instances 1, concurrency 1.** Two runs never overlap; a call while a run is in flight answers 429 and does
  nothing (design §8, §9). If the state changed under a run, the run raises `Monitor/StateConflict`, a warning, and keeps
  its report and Slack message.
- **Secrets come from Secret Manager,** one secret per environment name, mapped by name. A secret is read when an
  instance starts, so add a version and deploy a new revision (raw 12 G19).
- **`STAINLEX_MONITOR_DEPLOY_` is reserved.** The script's own inputs start with it, so `init` refuses an environment name that
  does, as `Monitor/InitParameterIdCollision`.
- **Scripts work,** because Deno is in the image.
- **The bill.** See section 3: the cold start counts toward vCPU-seconds (raw 12 G20).

## 8. Watch the watcher

A runner that stops, because a card expired, a schedule was deleted or an account was suspended, sends nothing. Missed-run
detection only fires when a run happens, so it cannot report its own death (design §12). Plan for it:

1. **Run two runners on different providers,** for example Cloudflare Workers and GitHub Actions. Give each its own state.
   If one dies, the other still alerts on your API. Neither reports that the other died.
2. **Set a `heartbeat` in `monitors/config.yml`:** after every run stainlex pings a URL of a service you choose, and that service alerts when the pings stop. See [Watch the API monitor itself with a heartbeat](../cli/guides/monitor-heartbeat.md). It watches the runner from outside, so it also catches a dead schedule.
3. **Or add a daily heartbeat check per runner,** against a cheap endpoint of your own. Its daily message is the runner
   saying it is alive, and a **missing** message is the alarm (design §12):

```yaml
name: heartbeat
description: This runner is alive. A missing daily message is the alarm.
schedule:
  every: 1d
notify: every-run
steps:
  - name: health endpoint
    request:
      method: GET
      url: "{{env.API_BASE_URL}}/health"
    assert:
      - source: status
        is: equals
        value: 200
```

4. **Expect duplicates.** With two runners, a real outage is reported twice. The card's Runner field names the provider
   (AWS Lambda, Cloudflare Workers or Google Cloud Run) so you can tell the messages apart (design §10).
5. **Redeploying on Workers** can report missed runs once, as in section 6 (design §12).

## 9. If it does not work

| You see | Cause | Fix |
|---|---|---|
| `Monitor/BundleScriptUnsupported` | A script on Workers, or no Linux x64 Deno for a Lambda layer. | Use Lambda or Cloud Run, or bundle on Linux x64. |
| `Monitor/BundleTooLarge` | The bundle is over the size cap. | Remove checks, or the Deno layer. |
| `Monitor/LiteralSecret` | A check file holds a secret. | Move it to `{{env.NAME}}` and rotate it. |
| `Monitor/InitParameterIdCollision` | Two environment names clash, or one starts with `STAINLEX_MONITOR_DEPLOY_`. | Rename it. |
| `Monitor/StateUnwritable` | The runner could not write its state. | Check the bucket or database and the role's rights. |
| Nothing arrives | The schedule or the account stopped. | Section 8: the heartbeat, and a second runner. |
