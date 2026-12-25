---
title: Schedule API tests in GitHub Actions
description: "Schedule API tests in GitHub Actions step by step: generate the cron workflow with stainlex monitor, add secrets, run it, read failures and alerts."
order: 2
group: Deploy monitors
---

# Schedule API tests in GitHub Actions

This guide shows how to schedule API tests in GitHub Actions with `stainlex monitor`. One command writes a workflow that runs on a cron schedule, runs only the checks that are due, keeps their state between runs and posts a failing check to Slack. Your checks stay as YAML files in your repository.

Why run checks this way, and what it costs compared with hosted tools: [API testing in GitHub Actions](https://stainlex.dev/api-testing-github-actions).

**What was run for real.** Every `stainlex` command and output below comes from the released CLI, `@stainlex/cli`, run on 2026-12-15. The job's commands were run in a `node:24-slim` container on a Windows laptop, and the Slack message was caught by a local web server. The workflow was not pushed to GitHub: the GitHub steps follow GitHub's own documentation, linked in each step.

## How it works

```text
GitHub Actions schedule (cron '3-59/5 * * * *', UTC, default branch only)
        │  every 5 minutes, or "Run workflow" by hand
        ▼
job "monitor" on ubuntu-latest
  1. restore .stainlex/monitor-state.json and .stainlex/cache from the Actions cache
  2. npx --yes @stainlex/cli@<version> monitor setup           (Deno for checks with scripts)
  3. npx --yes @stainlex/cli@<version> monitor run --due ...   (only the checks that are due)
        ├── your API: the requests in monitors/*.monitor.yml
        ├── Slack: one message when a check fails
        └── .stainlex/monitor-report.html → uploaded as the artifact "stainlex-monitor-report"
  4. save the state and the cache again, even after a failure
```

Use it for a single GitHub Actions API health check or a multi-step workflow like the example below. The workflow fires every 5 minutes. A check's own `schedule` (`every: 1h`, `cron: "*/15 * * * *"`) decides whether that run is due, so an hourly check runs once an hour.

## Before you start

- A GitHub repository you can push to, with Actions enabled.
- Node.js 24 or later on your machine, to run `npx @stainlex/cli`.
- Check files in a `monitors/` folder at the repository root. This guide uses the [example checks](monitors/): copy the five files into `monitors/`, or use your own.

| Example check | What it shows | Schedule |
|---|---|---|
| `booker-auth` | Logs in and saves a token. Other checks reuse it with `use:` | none: it runs only inside another check |
| `booking-lifecycle` | A 9-step workflow: log in, create, read, update, delete, confirm it is gone. Posts to Slack on failure | every 5 minutes |
| `httpbin-features` | Basic auth, query, headers, form, multipart and text bodies | `*/15 * * * *` |
| `posts-contract` | Assertions on JSON arrays | every hour |

`booking-lifecycle` sends its alerts to the webhook in `SLACK_WEBHOOK_URL`:

```yaml
slack: { webhook: '{{env.SLACK_WEBHOOK_URL}}' }
```

Run the checks once on your machine before you schedule them, with each secret set as an environment variable (the booking values are restful-booker's public demo login). `--no-notify` keeps this test run out of Slack:

```sh
$ export BOOKER_USERNAME=admin BOOKER_PASSWORD=password123 HTTPBIN_USER=monitor-user HTTPBIN_PASSWORD=s3cret-pass
$ stainlex monitor run --dir monitors --no-notify
PASS booker-auth (697 ms)
PASS booking-lifecycle (4541 ms)
PASS httpbin-features (2862 ms)
PASS posts-contract (267 ms)
4 of 4 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed
```

## Step 1: generate the GitHub Actions cron workflow

From the repository root:

```sh
$ npx --yes @stainlex/cli monitor init --target github
Wrote .github/workflows/stainlex-monitor.yml
```

`init` reads your checks to learn which secrets they use, and writes one file. It never overwrites a file: run it again and it stops with `Monitor/InitTargetExists`. Use `--output` to write the workflow somewhere else, and `--dir` if your checks are not in `monitors/`.

None of the example checks runs more often than every 5 minutes, so `init` printed no warning. A check scheduled more often than that gets `Monitor/ScheduleBelowRunnerMinimum`, because GitHub's shortest schedule is 5 minutes.

## Step 2: read the generated workflow

`.github/workflows/stainlex-monitor.yml` as `init` wrote it, without its 16-line header comment, which repeats the GitHub notes in this guide. In your file, `<version>` is the version of the CLI that ran `init`, so CI runs that one until you change it:

```yaml
name: stainlex monitor

on:
  schedule:
    - cron: '3-59/5 * * * *'
  workflow_dispatch: {}

permissions:
  contents: read

concurrency:
  group: stainlex-monitor
  cancel-in-progress: false

jobs:
  monitor:
    runs-on: ubuntu-latest
    env:
      # Where `monitor setup` puts Deno and its library cache, and where the monitors look for them. The cache steps
      # below keep this path, so only the first run (or the first run of a new stainlex version) downloads anything.
      STAINLEX_CACHE_DIR: .stainlex/cache
    steps:
      - uses: actions/checkout@v4
      - uses: actions/cache/restore@v4
        with:
          path: |
            .stainlex/monitor-state.json
            .stainlex/cache
          key: stainlex-monitor-state-${{ github.run_id }}
          restore-keys: |
            stainlex-monitor-state-
            stainlex-monitor-state-
      # Scripted checks (Runscope scripts) need Deno and its library cache; stainlex never downloads either at run
      # time. `monitor setup` installs both once, before the monitors run; delete this step if no check has a script.
      - name: Set up Deno for scripted checks
        run: npx --yes @stainlex/cli@<version> monitor setup
      - name: Run the due monitors
        run: npx --yes @stainlex/cli@<version> monitor run --due --runner-interval 5m --state .stainlex/monitor-state.json
        env:
          BOOKER_PASSWORD: ${{ secrets.BOOKER_PASSWORD }}
          BOOKER_USERNAME: ${{ secrets.BOOKER_USERNAME }}
          HTTPBIN_PASSWORD: ${{ secrets.HTTPBIN_PASSWORD }}
          HTTPBIN_USER: ${{ secrets.HTTPBIN_USER }}
          SLACK_WEBHOOK_URL: ${{ secrets.SLACK_WEBHOOK_URL }}
      - uses: actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a # v7.0.1
        if: always()
        with:
          name: stainlex-monitor-report
          path: .stainlex/monitor-report.html
          retention-days: 7
      - uses: actions/cache/save@v4
        if: always()
        with:
          path: |
            .stainlex/monitor-state.json
            .stainlex/cache
          key: stainlex-monitor-state-${{ github.run_id }}
```

What each part does:

- **`schedule` and `cron: '3-59/5 * * * *'`.** The job starts at minute 3 of the hour and every 5 minutes after, in UTC. `workflow_dispatch` adds a "Run workflow" button so you can start it by hand.
- **`concurrency` with `cancel-in-progress: false`.** Two runs never overlap. A run that starts while another is going waits for it.
- **The cache steps.** `.stainlex/monitor-state.json` holds each check's last result. The next run reads it, so a failure is reported once and a recovery is reported when the check passes again. `.stainlex/cache` holds Deno, so only the first run downloads it. The save step has `if: always()`, so the state is kept after a failed run too.
- **`monitor setup`.** Installs the pinned Deno that checks with `scripts:` need. Delete the step if none of your checks has a script.
- **`monitor run --due --runner-interval 5m`.** Runs only the checks whose schedule is due. `--runner-interval 5m` tells stainlex how often the job fires, so an every-minute check is not reported as missing four runs out of five.
- **`env:` with `secrets.*`.** One line per `{{env.NAME}}` in your checks. `init` writes the names, never a value.
- **`upload-artifact`.** The HTML report of every run, kept 7 days.

## Step 3: add the secrets to the repository

Each name in the `env:` block must exist as a repository secret. In GitHub ([GitHub docs: using secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)):

1. Open the repository and select **Settings**.
2. In the **Security** section of the sidebar, select **Secrets and variables**, then **Actions**.
3. On the **Secrets** tab, select **New repository secret**.
4. Enter the name, for example `BOOKER_PASSWORD`, and its value, then select **Add secret**.

Repeat for `BOOKER_USERNAME`, `HTTPBIN_PASSWORD`, `HTTPBIN_USER` and `SLACK_WEBHOOK_URL`. With the GitHub CLI, each `gh secret set` prompts for the value:

```sh
gh secret set BOOKER_PASSWORD
gh secret set BOOKER_USERNAME
gh secret set HTTPBIN_PASSWORD
gh secret set HTTPBIN_USER
gh secret set SLACK_WEBHOOK_URL
```

A secret that is missing reaches the job as an empty value. The check that uses it is skipped with `Monitor/EnvironmentVariableMissing`, and the run exits 1.

## Step 4: commit and push to the default branch

```sh
git add monitors .github/workflows/stainlex-monitor.yml
git commit -m "Add scheduled API checks"
git push
```

GitHub runs a scheduled workflow only from the default branch, and shows the "Run workflow" button only when the workflow file is on the default branch ([GitHub docs: events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)).

## Step 5: run it now and check the result

Do not wait for the schedule. Open the **Actions** tab, select **stainlex monitor**, then **Run workflow**. Or:

```sh
gh workflow run stainlex-monitor.yml
gh run list --workflow stainlex-monitor.yml
```

The "Run the due monitors" step prints one line per check. This is the same command run in a `node:24-slim` container, with the state cache empty:

```sh
$ npx --yes @stainlex/cli@<version> monitor run --due --runner-interval 5m --state .stainlex/monitor-state.json
PASS booking-lifecycle (18036 ms)
PASS httpbin-features (16759 ms)
PASS posts-contract (12516 ms)
3 of 3 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed
```

Three checks ran, because each has a schedule and none had run before. `booker-auth` has no schedule, so it runs only as part of `booking-lifecycle`. The timings are slow because the container ran under Docker Desktop on Windows; expect different numbers on a GitHub runner.

The same command a few minutes later, with the state restored from the cache, runs nothing:

```sh
$ npx --yes @stainlex/cli@<version> monitor run --due --runner-interval 5m --state .stainlex/monitor-state.json
0 of 0 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed
```

The restored state file says when each check last ran:

```json
{
  "schemaVersion": 1,
  "checks": [
    {
      "name": "booking-lifecycle",
      "lastRunAt": "2026-12-15T16:22:17.332Z",
      "lastStatus": "passed",
      "consecutiveFailures": 0,
      "failingSince": null,
      "scheduleIntervalMs": 300000
    },
    {
      "name": "httpbin-features",
      "lastRunAt": "2026-12-15T16:22:17.332Z",
      "lastStatus": "passed",
      "consecutiveFailures": 0,
      "failingSince": null,
      "scheduleIntervalMs": 900000
    },
    {
      "name": "posts-contract",
      "lastRunAt": "2026-12-15T16:22:17.332Z",
      "lastStatus": "passed",
      "consecutiveFailures": 0,
      "failingSince": null,
      "scheduleIntervalMs": 3600000
    }
  ]
}
```

To read a run's HTML report, download the `stainlex-monitor-report` artifact from the run's page, or:

```sh
gh run download --name stainlex-monitor-report
```

## Step 6: what a failed check looks like

To see a failure, set `BOOKER_PASSWORD` to a wrong value. The login step gets no token, and the check fails at step 1. This is `monitor run` printing it:

```sh
$ stainlex monitor run booking-lifecycle
FAIL booking-lifecycle (1939 ms)
  booking-lifecycle failed at step 1 of 9: booker-auth / create auth token (attempt 2 of 2)
  • json $.token notEmpty: expected notEmpty, got missing
  • Response: 200 in 217 ms
    {"reason":"Bad credentials"}
0 of 1 checks passed, 1 failed, 0 skipped; Slack: 1 sent, 0 failed
```

"attempt 2 of 2" is the check's `retries: 1`. The run exits 1, so the GitHub job is marked failed, and GitHub's own failure notification reaches whoever it is set to notify.

The Slack message is one POST to the webhook. This is the body stainlex sent, caught by a local server (the Runner field is the machine's host name, replaced here):

```json
{
  "text": "Monitor run completed. Full report saved at .stainlex/monitor-report.html.",
  "attachments": [
    {
      "color": "#D93F0B",
      "title": "monitor: booking-lifecycle",
      "text": "*booking-lifecycle* failed at step 1 of 9: booker-auth / create auth token (attempt 2 of 2)\n• assertion: extract token: no value at $.token\n• `json $.token notEmpty`: expected `notEmpty`, got `missing`\n• Response: 200 in 217 ms\n```\n{\"reason\":\"Bad credentials\"}\n```",
      "fields": [
        { "title": "Status", "value": "Failed", "short": true },
        { "title": "Requests executed", "value": "1", "short": true },
        { "title": "Environment", "value": "demo", "short": true },
        { "title": "Assertions passed", "value": "2 of 3", "short": true },
        { "title": "Runner", "value": "my-laptop", "short": true },
        { "title": "Scripts passed", "value": "0 of 0", "short": true },
        { "title": "Total response time (ms)", "value": "217", "short": true },
        { "title": "Schema checks", "value": "0 of 0", "short": true }
      ],
      "mrkdwn_in": ["text"]
    }
  ]
}
```

The password never appears in the output, the report or the message: stainlex hides the value of every `{{env.NAME}}` it reads. To explain a failure from a saved JSON report, use [`monitor explain`](../commands/monitor-explain.md).

## GitHub Actions cron API tests: limits and cost

- **5 minutes at most, and not on the minute.** GitHub's shortest schedule is once every 5 minutes, and the `schedule` event can be delayed when GitHub Actions is busy ([GitHub docs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)). For checks that must run every minute, use [AWS Lambda](aws-lambda.md), [Cloudflare Workers](cloudflare-workers.md) or [Google Cloud Run](gcp-cloud-run.md).
- **60 days of inactivity.** In a public repository, GitHub disables scheduled workflows after 60 days without repository activity. When that happens nothing runs and nothing is sent, so stainlex cannot warn you. Re-enable the workflow from the Actions tab.
- **Cost.** Standard GitHub-hosted runners are free in public repositories. In a private repository, Actions usage counts against your plan's included allowance, priced at $0.006 a minute for a standard Linux runner ([GitHub docs: Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions), 2026-12-15). A 5-minute schedule starts up to 8,928 jobs in a 31-day month, so measure your job's duration before you rely on the allowance.

## Turn it off or remove it

- **Pause:** in the Actions tab, select **stainlex monitor**, open the menu and select **Disable workflow**. Or `gh workflow disable stainlex-monitor.yml`.
- **Remove:** delete `.github/workflows/stainlex-monitor.yml` and push. Delete the repository secrets you added if nothing else uses them.

## FAQ

### How do I run API tests on a schedule in GitHub Actions?

Add a workflow with an `on.schedule` cron trigger that runs your test command. `stainlex monitor init --target github` writes one for you: it runs every 5 minutes, runs only the checks that are due, and keeps their state in the Actions cache.

### Can a GitHub Actions cron job run every minute?

No. The shortest interval GitHub allows is 5 minutes, and scheduled runs can start late under load. Use a serverless runner for one-minute checks.

### Why did my scheduled workflow stop running?

In a public repository, GitHub disables scheduled workflows after 60 days with no repository activity. A schedule also runs only from the default branch.

### Where do I put API keys for the checks?

In repository secrets, under the same name the check uses in `{{env.NAME}}`. Check files must not hold a secret: `monitor run` refuses one with `Monitor/LiteralSecret`.

### How do I get an alert when a scheduled API test fails?

Add `slack: { webhook: '{{env.SLACK_WEBHOOK_URL}}' }` to the check and store the webhook URL as a secret. The job also fails, so GitHub's own failure notifications apply.

## See also

- [`stainlex monitor init`](../commands/monitor-init.md) and [`stainlex monitor run`](../commands/monitor-run.md)
- [Schedule API tests in a GitLab scheduled pipeline](gitlab-ci.md)
- [API monitoring CLI quickstart](../quickstarts/monitor.md)
