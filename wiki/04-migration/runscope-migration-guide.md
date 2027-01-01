---
title: Migrate from Runscope in 10 minutes
status: draft 2026-12-11
sources:
  - ../99-method/raw/10-monitor-research.md
  - ../../docs/agents/monitor.md
---

# Migrate from Runscope in 10 minutes

This page takes a Runscope (BlazeMeter API Monitoring) bucket to a stainlex monitor that posts to Slack. It is
[F48](../02-spec/f48-stainlex-monitor.md) acceptance 2: from an export file to the first Slack message in under ten
minutes. It needs Node 24 or later (the repository's requirement), a Slack incoming webhook URL, and a Git
repository on GitHub or GitLab for the schedule. Every command below is checked against the real CLI. For depth, see the
[agent guide](../../docs/agents/monitor.md); for what each Runscope field becomes, see the
[mapping](runscope-mapping.md).

**Install.** Install the CLI from npm, or run it without installing (replace `<version>`). Everywhere below,
`stainlex` means the installed command.

```sh
npm i -g @stainlex/cli
npx --yes @stainlex/cli@<version> --version
```

## 1. Export the bucket from Runscope (about 2 minutes)

In Runscope, open a test and use its export action to download the test as a JSON file. Do this for each test you want
to keep, and put the files in one folder, for example `export/`. Runscope's help describes exports in
[import and export](https://help.blazemeter.com/docs/guide/api-monitoring-importing-exporting-tests.html), cited in
[raw 10](../99-method/raw/10-monitor-research.md), section 1.4.

- A test export holds `name`, `steps[]` (with their assertions, variables and scripts) and no environments. How to
  export an environment is **UNCONFIRMED**: raw 10 found no documented export shape for one. Export each environment
  the same way if Runscope offers it, and see the note in step 4 if it does not.
- The menu names and where the export action sits in Runscope's screens are **UNCONFIRMED**: raw 10 cites the help page
  only, not the screens.

*Alternative, UNCONFIRMED.* The importer can pull a bucket through the Runscope API instead of reading files:

```sh
stainlex monitor import runscope --bucket abcd1234 --token-env RUNSCOPE_ACCESS_TOKEN --dry-run
```

It reads the token from the variable you name and needs it exported first. The API routes it calls are UNCONFIRMED
(raw 10 section 1.4 lists the routes it found), so treat this as a shortcut to try, not the supported path.

## 2. Import the export (1 minute)

Look first. `--dry-run` lists the files that would be written and writes none:

```sh
stainlex monitor import runscope export/*.json --dry-run
```

Then import for real:

```sh
stainlex monitor import runscope export/*.json --out monitors
```

You see one `Wrote ...` line per file: a `<name>.monitor.yml` for each test, `monitors/environments.yml`, and
`monitors/runscope-import-report.md`, all directly under `monitors/`.

The import never overwrites a file (`Monitor/ImportTargetExists`): pass another `--out` or remove the old file on
purpose.

## 3. Read the report (2 minutes)

Open `monitors/runscope-import-report.md`. Read it top to bottom; it is short.

- **The table** has one row per test: its steps, how many converted, how many converted with changes, how many are
  manual, and the percentage that came across unchanged.
- **Converted** is a rewrite with no change in behaviour: `equal` becomes `equals`, a `property` becomes a JSON path, a
  secret becomes an `{{env.NAME}}` reference.
- **Converted with changes** is converted, but something differs: a 30 second interval rounded up, a default start time,
  a name stainlex could not confirm. Read each line.
- **Needs attention** lists every item with something for you to do, whatever its grade. This is your to-do list:
  moved secrets to set, retry settings to check, anything stainlex could not check to compare with Runscope.
- **The Manual column** counts steps stainlex did not convert (OAuth, client certificates, webhooks, unsupported
  integrations). The report says what to do by hand for each. Nothing is dropped silently.
- **Secrets moved to env** names each variable and where it came from. Names only, never values.
- **Values kept as plain text** lists values that stayed in the files, such as each environment's `baseUrl`. Check
  that none is a secret.
- **The engine note**: scripts run in Deno behind a Runscope-compatible shim, not on Runscope's own engine, so a script
  can behave differently. Run your script checks and compare.

The report's grading rules are in the [mapping](runscope-mapping.md) (the dated U-5 note).

## 4. Set the environment variables (2 minutes)

The report's "Needs attention" and "Secrets moved to env" sections name every variable the checks read. Export each
one in your shell. Stainlex writes no secret value to a file, so you supply them:

```sh
export RUNSCOPE_API_KEY=<your key>
export RUNSCOPE_MERCHANT_TOKEN=<your token>
```

- **Secrets** that were stored in Runscope variables are now `{{env.RUNSCOPE_<NAME>}}` references.
- **Basic auth** becomes an `Authorization: Basic {{env.NAME}}` header. Set that one variable to the base64 of
  `username:password`, for example `export RUNSCOPE_<OWNER>_BASIC_AUTH=$(printf 'user:pass' | base64)`. The report
  gives the exact name.
- **The Slack webhook.** If Runscope had a Slack integration, each check already has a `slack` route reading
  `{{env.RUNSCOPE_SLACK_WEBHOOK}}` (or one variable per channel when the bucket had several). Export your webhook URL
  there. The URL is a secret: it lives only in the environment, never in a file.

  ```sh
  export RUNSCOPE_SLACK_WEBHOOK=<your Slack webhook URL>
  ```

  If a check has no `slack` route, add this to it (and export `SLACK_WEBHOOK_URL`):

  ```yaml
  slack:
    webhook: "{{env.SLACK_WEBHOOK_URL}}"
  ```

- **No environment export?** Add the environments you need to `monitors/environments.yml` by hand, as described in the
  [agent guide](../../docs/agents/monitor.md) section 3.

## 5. Run it locally (1 minute)

If an imported check has a script, run `stainlex monitor setup` once first: it downloads Deno, which `monitor run` never
does, and without it every scripted step fails as `script`.

```sh
stainlex monitor run --format pretty --no-notify
```

You see one line per check, `PASS name (ms)` or `FAIL name (ms)`, the failed step and why under each failure, and a
last line such as `4 of 4 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed`. The exit code is 0 only when
everything passed. A `SKIP` names the `Monitor/*` code behind it: usually a variable you have not exported
(`Monitor/EnvironmentVariableMissing`). Fix what a failure points at, then run again. The run also writes
`.stainlex/monitor-report.html`, a self-contained page you can open in a browser. If something fails you do not
understand, see "Debug with explain" in the [agent guide](../../docs/agents/monitor.md).

To see Slack work now, drop `--no-notify` and set `notify: every-run` on one check (the default posts only on a
failure); remove the line afterwards:

```sh
stainlex monitor run catalogue
```

## 6. Run it in CI (2 minutes)

```sh
stainlex monitor init --ci github
```

This writes `.github/workflows/stainlex-monitor.yml` and never overwrites a file (`Monitor/InitTargetExists`). For
GitLab use `stainlex monitor init --ci gitlab`, which writes a job to paste into `.gitlab-ci.yml` (and see the
[agent guide](../../docs/agents/monitor.md) section 7 for the pipeline schedule it also needs). The workflow runs every
five minutes, runs the checks that are due, keeps its state in the CI cache and uploads the HTML report as an artifact.
It installs with the `npx` line from the top of this page, runs `monitor setup`, and caches `.stainlex/cache`.

**Scripts need Deno.** The generated workflow runs `stainlex monitor setup` itself, before the checks.

Then give the workflow your secrets:

1. Add every variable from step 4 as a repository secret under the same name (on GitHub: Settings, Secrets and
   variables, Actions).
2. Nothing more to wire: the generated workflow already passes each variable the checks and `monitors/environments.yml`
   use to the run step from `secrets` (an `env:` block, sorted). On GitLab it lists them in a comment; define them as
   CI/CD variables.
3. Commit `monitors/` and the workflow, and push. Start it from the Actions tab (it can run on demand) or wait for the
   schedule.

A check scheduled more often than every 5 minutes raises `Monitor/ScheduleBelowRunnerMinimum`: CI cannot run that
fast. If the scheduler ever stops, nothing runs and nothing is sent; stainlex cannot alert on its own silence.

### Or run it off your production cloud

If production and the monitor share one cloud account, an outage there silences both. stainlex can run the same checks
on AWS Lambda, Cloudflare Workers or GCP Cloud Run instead of CI. It writes the files; you run every deploy command
yourself (stainlex never deploys, hosts or phones home):

```sh
stainlex monitor bundle --target cloudflare-workers
stainlex monitor init --target cloudflare-workers
```

Use `aws-lambda` for Lambda; Cloud Run needs `monitor init --target gcp-cloud-run` and no bundle. **Imported Runscope
scripts need Deno, which Workers do not support**: `monitor bundle --target cloudflare-workers` refuses them
(`Monitor/BundleScriptUnsupported`), so use Lambda or Cloud Run for those. Every runner fires once a minute and takes
the same `{{env.NAME}}` secrets. Costs, limits and the commands per provider are in
[Run your monitor off your production cloud](../../docs/agents/monitor-off-production-cloud.md); a short form is in the
[agent guide](../../docs/agents/monitor.md) section 7.

## 7. The first Slack message

By default stainlex posts when a check fails, and again when it recovers. Run the workflow with a check that
fails or has `notify: every-run`, and one message arrives in the channel of your webhook. It has:

- A top line, `Monitor run completed.`, with a **View full run** link and an **Edit check** link. View full run opens
  the CI run, where the HTML report is attached as the `stainlex-monitor-report` artifact. Run by the daemon or from
  your shell, the card names the report's saved path instead of linking.
- One card per check, failed ones first (at most 5, then "and N more"). The bar is **red** for a failed check and
  **green** for a passed or recovered one.
- Each card's title is the run label and the check name. Its fields are Status (Passed, Failed, or Recovered after k
  failed runs), Requests executed, Environment, Assertions passed, Runner (GitHub Actions, GitLab CI or the daemon's
  host), Scripts passed, Total response time and Schema checks.
- A failed card adds what failed: the step and its attempt, up to 5 failed assertions with expected and actual, the
  response status and time, and an excerpt of the body (500 characters at most).

Secrets never appear in the message: a resolved environment value is replaced by its `{{env.NAME}}` name, and the
webhook URL is never printed. That is the migration done. Take `notify: every-run` back out when you have seen the
card.

## If it does not work

| You see | Cause | Fix |
|---|---|---|
| `Monitor/EnvironmentVariableMissing` | A `{{env.NAME}}` is not set, or is empty. | Export it, or add the CI secret under the same name. |
| `Monitor/SlackWebhookMissing` | `slack.webhook` is not exactly `"{{env.NAME}}"`. | Write it that way. |
| `Monitor/ImportFileInvalid` | A file is not a Runscope export. | Export it again. |
| Nothing posted | A passing check with `notify: failures` posts nothing. | Set `notify: every-run` for the first test. |
