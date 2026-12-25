---
title: GitLab scheduled pipeline for API tests
description: "Run API tests in a GitLab scheduled pipeline step by step: generate the CI job with stainlex monitor, set CI/CD variables and create the schedule."
order: 3
group: Deploy monitors
---

# GitLab scheduled pipeline for API tests

This guide sets up a GitLab scheduled pipeline for API tests with `stainlex monitor`. One command writes a CI job that runs only in scheduled pipelines, runs the checks that are due, keeps their state in the GitLab cache and posts a failing check to Slack. You add the job, the CI/CD variables and the pipeline schedule.

Why run API checks in GitLab CI at all, and how it compares with hosted monitors: [API testing in GitLab CI](https://stainlex.dev/api-testing-gitlab-ci).

**What was run for real.** Every `stainlex` command and output below comes from the released CLI, `@stainlex/cli`, run on 2026-12-15. The job's two commands were run in a `node:24-slim` container, the image the job names, on a Windows laptop. The job was not run on GitLab: the GitLab steps follow GitLab's documentation, linked in each step.

## How it works

```text
GitLab pipeline schedule (Build > Pipeline schedules, a cron you choose)
        │  CI_PIPELINE_SOURCE == "schedule"
        ▼
job "stainlex-monitor" (image node:24-slim)
  cache: .stainlex/monitor-state.json and .stainlex/cache (Deno)
  1. npx --yes @stainlex/cli@<version> monitor setup          (Deno for checks with scripts)
  2. npx --yes @stainlex/cli@<version> monitor run --due ...  (only the checks that are due)
        ├── your API: the requests in monitors/*.monitor.yml
        ├── Slack: one message when a check fails
        └── artifact: .stainlex/monitor-report.html, kept 7 days
```

## Before you start

- A GitLab project with CI/CD and a runner. GitLab.com's instance runners work.
- Node.js 24 or later on your machine, to run `npx @stainlex/cli`.
- Check files in a `monitors/` folder at the repository root. This guide uses the [example checks](monitors/): copy the five files into `monitors/`, or use your own.

| Example check | What it shows | Schedule |
|---|---|---|
| `booker-auth` | Logs in and saves a token. Other checks reuse it with `use:` | none: it runs only inside another check |
| `booking-lifecycle` | A 9-step workflow: log in, create, read, update, delete, confirm it is gone. Posts to Slack on failure | every 5 minutes |
| `httpbin-features` | Basic auth, query, headers, form, multipart and text bodies | `*/15 * * * *` |
| `posts-contract` | Assertions on JSON arrays | every hour |

Run them once on your machine first, with each secret set as an environment variable (the booking values are restful-booker's public demo login). `--no-notify` keeps this test run out of Slack:

```sh
$ export BOOKER_USERNAME=admin BOOKER_PASSWORD=password123 HTTPBIN_USER=monitor-user HTTPBIN_PASSWORD=s3cret-pass
$ stainlex monitor run --dir monitors --no-notify
PASS booker-auth (697 ms)
PASS booking-lifecycle (4541 ms)
PASS httpbin-features (2862 ms)
PASS posts-contract (267 ms)
4 of 4 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed
```

## Step 1: generate the GitLab CI job

From the repository root:

```sh
$ npx --yes @stainlex/cli monitor init --target gitlab
Wrote stainlex-monitor.gitlab-ci.yml
```

`init` reads your checks to learn which secrets they use and writes one file. It never overwrites a file (`Monitor/InitTargetExists`). Use `--output` for another path and `--dir` if your checks are not in `monitors/`.

## Step 2: a GitLab scheduled pipeline example job

`stainlex-monitor.gitlab-ci.yml` as `init` wrote it, without its 12-line header comment. The header says to paste the job into `.gitlab-ci.yml`, create a schedule, set `STAINLEX_MONITOR_RUNNER_INTERVAL` to its interval, and define these CI/CD variables: `BOOKER_PASSWORD`, `BOOKER_USERNAME`, `HTTPBIN_PASSWORD`, `HTTPBIN_USER`, `SLACK_WEBHOOK_URL`. In your file, `<version>` is the version of the CLI that ran `init`.

```yaml
stainlex-monitor:
  image: node:24-slim
  rules:
    - if: '$CI_PIPELINE_SOURCE == "schedule"'
  variables:
    STAINLEX_MONITOR_RUNNER_INTERVAL: 5m
    # Where `monitor setup` puts Deno and its library cache, and where the monitors look for them; the cache below
    # keeps this path, so only the first run downloads anything.
    STAINLEX_CACHE_DIR: .stainlex/cache
  cache:
    key: stainlex-monitor-state
    paths:
      - .stainlex/monitor-state.json
      - .stainlex/cache
  script:
    # Scripted checks (Runscope scripts) need Deno and its library cache; stainlex never downloads either at run
    # time. `monitor setup` installs both once, before the monitors run; delete this line if no check has a script.
    - npx --yes @stainlex/cli@<version> monitor setup
    - npx --yes @stainlex/cli@<version> monitor run --due --runner-interval "$STAINLEX_MONITOR_RUNNER_INTERVAL" --state .stainlex/monitor-state.json
  artifacts:
    when: always
    paths:
      - .stainlex/monitor-report.html
    expire_in: 7 days
```

What each part does:

- **`rules: if: '$CI_PIPELINE_SOURCE == "schedule"'`.** The job runs only in pipelines a schedule starts, never on a push.
- **`STAINLEX_MONITOR_RUNNER_INTERVAL: 5m`.** How often your schedule fires. `monitor run` uses it to judge missed runs, so it must equal the schedule's interval (step 5).
- **`cache`.** Keeps `.stainlex/monitor-state.json` (each check's last result) and `.stainlex/cache` (Deno) between pipelines, so a failure is reported once and a recovery is reported when the check passes again.
- **`monitor setup`.** Installs the pinned Deno for checks with `scripts:`. Delete the line if none of your checks has a script.
- **`monitor run --due`.** Runs only the checks whose own schedule is due.
- **`artifacts` with `when: always`.** Keeps each run's HTML report for 7 days, failed runs included.
- **The CI/CD variables the header names.** One per `{{env.NAME}}` in your checks. `init` never writes a value.

## Step 3: add the job to .gitlab-ci.yml

Paste the `stainlex-monitor` job into your `.gitlab-ci.yml`. If the project has no `.gitlab-ci.yml` yet, rename the generated file to `.gitlab-ci.yml`.

If your other jobs have no `rules`, they run in scheduled pipelines too. To keep a job out of them, give it a rule that excludes schedules:

```yaml
rules:
  - if: $CI_PIPELINE_SOURCE == "schedule"
    when: never
  - when: on_success
```

Commit and push the job and the `monitors/` folder.

## Step 4: set the GitLab scheduled pipeline variables

In GitLab ([GitLab docs: CI/CD variables](https://docs.gitlab.com/ci/variables/)):

1. In the project, select **Settings** > **CI/CD**.
2. Expand **Variables** and select **Add variable**.
3. Enter the **Key**, for example `BOOKER_PASSWORD`, and the **Value**.
4. Choose **Visibility**. A masked value must be one line, without spaces, and 8 characters or longer, so `BOOKER_USERNAME=admin` must stay **Visible**. Clear **Expand variable reference** for masked values.
5. **Protect variable** makes it available only on protected branches and tags. Leave it selected only if your schedule targets a protected branch.

Add `BOOKER_PASSWORD`, `BOOKER_USERNAME`, `HTTPBIN_PASSWORD`, `HTTPBIN_USER` and `SLACK_WEBHOOK_URL`. A missing variable skips the check that uses it with `Monitor/EnvironmentVariableMissing`, and the job fails.

Masked in GitLab or not, every `{{env.NAME}}` value is hidden in stainlex's own output, Slack messages and reports.

## Step 5: create the GitLab pipeline schedule

In GitLab ([GitLab docs: scheduled pipelines](https://docs.gitlab.com/ci/pipelines/schedules/)):

1. In the project, select **Build** > **Pipeline schedules**, then **New schedule**.
2. In **Interval Pattern**, enter a custom cron such as `*/5 * * * *`.
3. In **Select target branch or tag**, choose the branch that holds the job, usually the default branch.
4. Save the schedule.

**Match the interval to your plan.** On GitLab.com, the schedule worker runs every 5 minutes, and each schedule may start at most 24 pipelines a day on the Free tier and 288 on paid tiers ([GitLab.com settings](https://docs.gitlab.com/user/gitlab_com/), 2026-12-15). So on Free, schedule `0 * * * *` (hourly) and set `STAINLEX_MONITOR_RUNNER_INTERVAL: 1h` in the job. On a paid tier, `*/5 * * * *` with the generated `5m` works.

The scheduled pipeline runs with the permissions of the schedule's owner, the person who created it.

## Step 6: run the schedule now and check the result

On **Build** > **Pipeline schedules**, select **Run scheduled pipeline** (the play icon) next to the schedule. GitLab allows this once a minute. The pipeline runs as a scheduled one, so the job's rule matches.

The job log shows the two commands. This is the same `script` run in `node:24-slim`, with the cache empty (download lines shortened):

```sh
$ npx --yes @stainlex/cli@<version> monitor setup
fetching https://github.com/denoland/deno/releases/download/v2.9.8/deno-x86_64-unknown-linux-gnu.zip
…
fetching https://registry.npmjs.org/underscore/-/underscore-1.13.6.tgz
Deno: /builds/project/.stainlex/cache/deno/2.9.8/linux-x64/deno
Script libraries: /builds/project/.stainlex/cache/deno-dir
$ npx --yes @stainlex/cli@<version> monitor run --due --runner-interval "$STAINLEX_MONITOR_RUNNER_INTERVAL" --state .stainlex/monitor-state.json
PASS booking-lifecycle (18036 ms)
PASS httpbin-features (16759 ms)
PASS posts-contract (12516 ms)
3 of 3 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed
```

The three scheduled checks ran because none had run before. `booker-auth` has no schedule, so it runs only inside `booking-lifecycle`. The timings are slow because the container ran under Docker Desktop on Windows; expect different numbers on a GitLab runner.

The next pipeline restores both from the cache. With nothing due, `monitor setup` prints nothing and the run does nothing:

```sh
$ npx --yes @stainlex/cli@<version> monitor run --due --runner-interval "$STAINLEX_MONITOR_RUNNER_INTERVAL" --state .stainlex/monitor-state.json
0 of 0 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed
```

To read a run's HTML report, open the job and browse or download its artifacts.

## Step 7: what a failed check looks like

Set `BOOKER_PASSWORD` to a wrong value and run the schedule again. The login step gets no token:

```sh
$ npx --yes @stainlex/cli@<version> monitor run --due --runner-interval "$STAINLEX_MONITOR_RUNNER_INTERVAL" --state .stainlex/monitor-state.json
FAIL booking-lifecycle (4829 ms)
  booking-lifecycle failed at step 1 of 9: booker-auth / create auth token (attempt 2 of 2)
  • json $.token notEmpty: expected notEmpty, got missing
  • Response: 200 in 1023 ms
    {"reason":"Bad credentials"}
…
```

"attempt 2 of 2" is the check's `retries: 1`. The command exits 1, so the job and the pipeline fail, and GitLab's failed-pipeline notifications apply. The Slack message stainlex posted, caught by a local server (the Runner field is the container's host name):

```json
{
  "text": "Monitor run completed. Full report saved at .stainlex/monitor-report.html.",
  "attachments": [
    {
      "color": "#D93F0B",
      "title": "monitor: booking-lifecycle",
      "text": "*booking-lifecycle* failed at step 1 of 9: booker-auth / create auth token (attempt 2 of 2)\n• assertion: extract token: no value at $.token\n• `json $.token notEmpty`: expected `notEmpty`, got `missing`\n• Response: 200 in 1023 ms\n```\n{\"reason\":\"Bad credentials\"}\n```",
      "fields": [
        { "title": "Status", "value": "Failed", "short": true },
        { "title": "Requests executed", "value": "1", "short": true },
        { "title": "Environment", "value": "demo", "short": true },
        { "title": "Assertions passed", "value": "2 of 3", "short": true },
        { "title": "Runner", "value": "4d391d3ccff0", "short": true },
        { "title": "Scripts passed", "value": "0 of 0", "short": true },
        { "title": "Total response time (ms)", "value": "1023", "short": true },
        { "title": "Schema checks", "value": "0 of 0", "short": true }
      ],
      "mrkdwn_in": ["text"]
    }
  ]
}
```

In that same container run, the two checks with scripts also failed with "the script ran past 5000 ms": Deno was slow to start from a folder shared from Windows into Docker Desktop. If you see it on a runner, check how fast the runner's disk is before you suspect your API.

## Limits and cost of scheduled pipelines

- **Not on the minute.** GitLab.com's schedule worker runs every 5 minutes, and the Free tier allows 24 pipelines a day per schedule. Checks that must run every minute belong on [AWS Lambda](aws-lambda.md), [Cloudflare Workers](cloudflare-workers.md) or [Google Cloud Run](gcp-cloud-run.md).
- **Compute minutes.** On GitLab.com instance runners, a job uses its duration in minutes times the runner's cost factor, 1 for the small Linux runner. Free namespaces receive 400 compute minutes a month ([GitLab docs: compute minutes](https://docs.gitlab.com/ci/pipelines/compute_minutes/), 2026-12-15). An hourly schedule starts up to 744 jobs in a 31-day month, so measure your job's duration against that.
- **The schedule owner.** Scheduled pipelines run with the permissions of the schedule's owner. To take over another person's schedule, a Maintainer or Owner selects **Take ownership of pipeline schedule** on the Pipeline schedules page.

## Turn it off or remove it

- **Pause or delete the schedule:** edit it on **Build** > **Pipeline schedules**, or deactivate it (`active` set to false) or delete it with the [pipeline schedules API](https://docs.gitlab.com/api/pipeline_schedules/).
- **Remove the job:** delete the `stainlex-monitor` job from `.gitlab-ci.yml`, then the CI/CD variables you added.

## FAQ

### How do I run a GitLab pipeline on a schedule?

Create a pipeline schedule under **Build** > **Pipeline schedules** with a cron interval and a target branch. A job that should run only then uses the rule `$CI_PIPELINE_SOURCE == "schedule"`, as the generated job does.

### Why does my GitLab scheduled pipeline not run every 5 minutes?

On GitLab.com, the Free tier allows 24 pipelines a day per schedule, so a 5-minute cron is slowed to about once an hour. Paid tiers allow 288 a day.

### How do I pass secrets to a GitLab scheduled pipeline?

Add them as project CI/CD variables under the names the checks use in `{{env.NAME}}`. A variable marked **Protect variable** reaches only protected branches.

### Can I run the scheduled pipeline by hand?

Yes. Select **Run scheduled pipeline** next to the schedule. GitLab allows it once a minute.

### Do my other jobs run in the scheduled pipeline?

Yes, unless their `rules` exclude schedules. Add the `when: never` rule shown in step 3 to keep them out.

## See also

- [`stainlex monitor init`](../commands/monitor-init.md) and [`stainlex monitor run`](../commands/monitor-run.md)
- [Schedule API tests in GitHub Actions](github-actions.md)
- [API monitoring CLI quickstart](../quickstarts/monitor.md)
