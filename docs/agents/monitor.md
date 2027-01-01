---
title: stainlex monitor, a guide for AI agents
---
# stainlex monitor: a guide for AI agents

This page is for an agent that has nothing else to go on. Follow it top to bottom and you can create, run, debug and
schedule a monitor with the `stainlex` command line alone. Nothing here needs an account, a hosted service or a
prompt: every command is non-interactive, every failure has a stable code or a report field, and stainlex sends requests,
redirects included, only to hosts your checks name, to your Slack webhook, and (with `--bucket`) to the Runscope API.

A monitor is a set of **check files**. Each check is a short YAML file of steps that call your API and assert on what
comes back. `stainlex monitor run` runs them, prints a report and sets an exit code a CI job can act on.

## 1. Install

Install the CLI with `npm i -g @stainlex/cli`. `stainlex monitor init` writes these lines into the workflows it
generates, so a CI job needs no install step:

```sh
npx --yes @stainlex/cli monitor setup
npx --yes @stainlex/cli monitor run
```

Everything below says `stainlex`. **Scripts need Deno**, which `monitor run` never downloads. Fetch it once with
`stainlex monitor setup`; it caches Deno and its script libraries in the directory `STAINLEX_CACHE_DIR` names (the
generated workflows use `.stainlex/cache`), and running it again does nothing:

```sh
stainlex monitor setup
```

Or run the container `ghcr.io/stainlexhq/stainlex-monitor:latest`, which already holds Deno.

## 2. Write a check

Checks live in `monitors/`, one per file, named `<name>.monitor.yml`. Here is a complete check. It needs no SDK and no
spec. `API_BASE_URL` is an environment variable you export, for example `export API_BASE_URL=http://localhost:3000`.

```yaml
name: health
description: The API answers its health endpoint.
steps:
  - name: health endpoint
    request:
      method: GET
      url: "{{env.API_BASE_URL}}/health"
    assert:
      - { source: status, is: equals, value: 200 }
      - { source: json, path: $.status, is: equals, value: ok }
```

Run it:

```sh
stainlex monitor run --no-notify
```

This one sends a Bearer token, creates an order, and reads it back with the id the API answered:

```yaml
name: order-round-trip
variables: { item: coffee }
steps:
  - name: create an order
    request:
      method: POST
      url: "{{env.API_BASE_URL}}/orders"
      headers:
        authorization: "Bearer {{env.API_TOKEN}}"
      json: { item: "{{item}}", quantity: 2 }
    assert:
      - { source: status, is: equals, value: 201 }
    extract:
      - { from: json, path: $.id, as: orderId }
  - name: read it back
    request:
      method: GET
      url: "{{env.API_BASE_URL}}/orders/{{orderId}}"
      headers:
        authorization: "Bearer {{env.API_TOKEN}}"
    assert:
      - { source: json, path: $.item, is: equals, value: "{{item}}" }
      - { source: responseTime, is: lessThan, value: 2000 }
```

### The shape of a check file

- `name` (required): unique, lower case letters, digits and `-`.
- `description`, `environment` (a key of `environments.yml`), `schedule`, `notify`, `slack`, `alerts` (channel names from
  `monitors/config.yml`), `retries`, `timeoutMs`, `variables`.
- `steps` (required, 1 to 100). Each step has exactly one of `request`, `call`, `pause`, `use` ([monitor-steps](monitor-steps.md)) or `if` (a condition block).
- `schedule` has exactly one of `every` (`1m` to `1d`, in `m`, `h` or `d`) or `cron` (five fields, UTC; no `L`, `W`,
  `#` or seconds).
- `notify` is `failures` (the default) or `every-run`.
- `retries` is 0 to 3. A failed attempt runs again from step 1 with fresh variables; the check passes if any attempt
  passes.
- `timeoutMs` is the default per step, 1 to 120000, default 30000.

A `request` step takes `method` (GET, POST, PUT, PATCH, DELETE, HEAD or OPTIONS), exactly one of `url` (absolute) or
`path` (joined to `{{baseUrl}}`), `headers`, `basicAuth` ([monitor-steps](monitor-steps.md)), `query`, and at most one body: `json`, `form`, `multipart` or `text`. A
`pause` step is a duration from `1s` to `180s`, such as `pause: 5s`. A step can also carry `name`, `note`, `timeoutMs`,
`assert` and `extract`. A redirect to a host the check does not name fails the step as `network`.

Templates: `{{name}}` reads a variable, `{{env.NAME}}` reads an environment variable, `{{baseUrl}}` is the
environment's base URL, and `\{{` writes a literal `{{`. There are no other expressions. An unresolved `{{name}}` fails
the step as `unresolvedVariable`. They work in every value of a request (`url`, `path`, `headers`, `query`, `basicAuth`
and the body, but not its keys), in `with`, in the `value` of an assertion, in the `variables` of a `use` step and in an
environment's `headers`. An environment's `variables` read `{{env.NAME}}` only. So does a `baseUrl`. A check's own `variables` are sent as written.

**Assertions** are `{ source, path | name, is, value }`. Sources: `status`, `header` (with `name`), `json` (with
`path`), `text`, `responseTime` (milliseconds), `responseSize` (bytes). Operators: `empty`, `notEmpty`, `equals`, `notEquals`, `contains`,
`notContains`, `hasKey`, `hasValue`, `isNull`, `isNumber`, `lessThan`, `lessThanOrEqual`, `greaterThan`,
`greaterThanOrEqual`. `empty`, `notEmpty`, `isNull` and `isNumber` take no `value`. Every assertion in a step is
evaluated, so one report shows all that failed. The JSON path subset is `$`, `.name`, `['name']`, `[n]` and `[-n]`;
filters, wildcards and recursive descent raise `Monitor/JsonPathUnsupported`.

**Extraction** saves a value for later steps: `extract: [{ from: json, path: $.id, as: cardId }]`, then `{{cardId}}`.
`from` is `json`, `header` (with `name`), `status` or `text` (the whole body).

**`matchesSchema`** checks the response body against the response schema the OpenAPI spec gives that operation. It
needs stainlex to find your spec and config (the global `--spec` and `--config` flags, or the usual discovery), so it
belongs in a project that has them:

```yaml
name: cards-list
schedule:
  every: 5m
steps:
  - request:
      method: GET
      path: /v1/cards
    assert:
      - { source: status, is: equals, value: 200 }
      - matchesSchema: true
```

A `call` step names an SDK method instead of a raw request: `call: cards.retrieve` with `with: { cardId: "{{cardId}}" }`,
using the SDK's own parameter names. It also needs the spec and config.

To print the JSON Schema of a check file (for an editor or to validate your own output), or of the run report:

```sh
stainlex monitor schema
stainlex monitor schema --report
```

## 3. Environments, headers and secrets

`monitors/environments.yml` defines named environments. A check selects one with `environment: <name>`, or you pick one
for the whole run with `--environment`. A name in neither this file nor the SDK model skips the check.

```yaml
environments:
  staging:
    baseUrl: https://staging.example.test
    variables:
      region: eu
    headers:
      x-api-key: "{{env.STAGING_API_KEY}}"
  production:
    baseUrl: https://api.example.test
    headers:
      x-api-key: "{{env.PRODUCTION_API_KEY}}"
```

- `baseUrl` is an http or https URL, written out or read from a variable: `baseUrl: "{{env.API_BASE_URL}}"`. Any other
  template in it is refused (`Monitor/CheckFileInvalid`). It is optional: without it, stainlex uses the SDK model's environment of that name, then the spec's first
  server.
- `variables` are available as `{{name}}`. Check `variables` override them.
- `headers` are added to every request of every check in that environment. A step's own `headers` apply to that step
  only and win over the environment's. stainlex also sends [four headers of its own](monitor-steps.md#the-headers-stainlex-sends).

### Secrets rules

1. Secrets reach stainlex only through environment variables, written in files as `{{env.NAME}}`. Never put a token,
   key, password or cookie in a check file, an environments file, a report, a log line or a commit.
2. A literal secret anywhere in a check file (a variable, header, query, form or multipart value, body, URL, `with`
   payload or script string) raises `Monitor/LiteralSecret`. It fires when the name looks secret (`Authorization`,
   `api_key`, `token`) or the value does (a credential, a JWT, a prefixed token, a high-entropy string). Move it to
   an environment variable. A value that holds any `{{...}}` is never flagged.
3. **The Slack webhook URL is a secret.** `slack.webhook` must be exactly `"{{env.NAME}}"` (else
   `Monitor/SlackWebhookMissing`). Export the URL in the shell or store it as a CI secret.
4. Every `{{env.NAME}}` a check uses must be set and not empty, or that check is skipped (`Monitor/EnvironmentVariableMissing`) and
   the run fails.
5. Outputs are redacted: a resolved `{{env.NAME}}` value of 4 or more characters is replaced by `{{env.NAME}}` in
   reports, Slack text, response excerpts and `explain` output, and `Authorization`, `Cookie` and `Set-Cookie` values
   are never printed. The state file holds names, times and statuses only. Do not rely on redaction to excuse a secret
   in a file.

To send results to Slack, add a route and export the secret:

```yaml
slack:
  webhook: "{{env.SLACK_WEBHOOK_URL}}"
```

Slack posts one message per webhook route per run, with one card per check (failed ones first, at most 5). Pass `--no-notify` to skip it.
A run that fails because a message was not delivered exits 1. More channels, history, conditions: [monitor-history-alerts-conditions](monitor-history-alerts-conditions.md).

## 4. Run, and read the report

```sh
stainlex --format json monitor run --dir monitors --no-notify
```

Useful flags of `monitor run [names...]`: `--dir <dir>` (default `monitors`), `--state <file>` (default
`.stainlex/monitor-state.json`), `--due` (only checks whose schedule is due), `--environment <name>`, `--label <text>`,
`--runner-interval <duration>` (such as `5m`, used by CI), `--no-notify`, `--report-file <file>`, `--no-report-file`, `--location <id>`, `--history <store>`.
Name checks to run just those: `stainlex monitor run health`. An unknown name exits 2. `--format` is a global flag and
works before `monitor` or at the end: `pretty` (default), `json`, or `junit` (`run` only). `jsonl` is for `monitor daemon` only.

Every run also writes one self-contained HTML report, `.stainlex/monitor-report.html` by default: no JavaScript, no
external assets, secrets redacted. Open it in a browser, or attach it to the CI run as an artifact. If the file cannot
be written, the run is still printed and its state is written, `Monitor/ReportFileUnwritable` is in the report's
`diagnostics` and the exit code is 1: make the directory writable, or pass `--no-report-file`.

### Reading the JSON report

`--format json` prints one document to stdout. Save it to a file to explain it later:

```sh
stainlex --format json monitor run --no-notify > report.json
```

Read it top down:

- `isFailing`: `true` when any check failed or was skipped, or a message was not delivered.
- `checks[]`, sorted by name: `name`, `file`, `status` (`passed`, `failed`, `skipped` or `notRun`), `attempts`, `durationMs`, `recovered`, `missedRuns`, `overlapSkipped`, and `steps[]`. `notRun`: a serverless run's time limit came first; it alerts nobody, the check is due next run, and the summary line, the HTML report and the messages are headed `Run incomplete` with how many (`Run failed` once a check failed).
- `steps[]`: `index`, `label`, `status` (`passed`, `failed`, `skipped` or `notRun`), `failure`, `request`, `response`,
  `assertions[]`, `extracted`.
- `failure` is `{ kind, reason }`. `kind` is `assertion`, `timeout`, `network`, `unresolvedVariable`, `script`,
  `checkTimeout` or `configuration`.
- `response` is `{ status, timeMs, sizeBytes, excerpt }`; `excerpt` is at most 500 characters.
- `assertions[]` is `{ description, status, expected, actual }`: compare `expected` with `actual` to see what changed.
- `notifications[]` is `{ webhook, status, reason }`: `status` is `sent`, `failed` or `notSent`. `webhook` is the
  `{{env.NAME}}` reference, never the URL.
- `diagnostics[]` holds the `Monitor/*` diagnostics raised while loading (section 9). **A failed check is a result in
  `checks`, never a diagnostic.**

The first failed step of an attempt ends that attempt; later steps are `notRun`.

### Exit codes

| Code | Meaning |
|---|---|
| 0 | Every check passed and every message was delivered. |
| 1 | A check failed or was skipped, a message was not delivered, or a `Monitor/*` Error was raised. |
| 2 | Usage error: an unknown flag, an unknown check name, an unreadable report file. |
| 3 | Internal error. |
| 130, 143 | Interrupted by SIGINT or SIGTERM. An interrupt before any Slack message is accepted sends nothing and writes nothing more. Once Slack accepted a message, the run still writes its state and report, so a restart does not alert again. |

## 5. Debug with explain

`explain` reads a saved JSON report and prints, for each failed or skipped check, what failed, the evidence, the likely class and
the next command to run. It runs offline and writes nothing.

```sh
stainlex monitor explain report.json
stainlex --format json monitor explain report.json
```

The classes are decided by fixed rules, so the same report always gives the same answer:

| Class | Usual cause | Fix |
|---|---|---|
| `network` | The host could not be reached. | Check the URL and `baseUrl`, DNS, and that the service is up. |
| `timeout` | No response in time. | Raise `timeoutMs` only if the API is meant to be that slow; otherwise treat as an outage. |
| `status` | An unexpected status code. | Read `response.excerpt`; fix the request, the credentials, or the expected status. |
| `schemaDrift` | The body no longer matches the spec. | Decide which is right, the API or the spec, and fix that side. |
| `assertion` | Another assertion did not hold. | Compare `expected` and `actual` in the report and correct the assertion or the API. |
| `unresolvedVariable` | A `{{name}}` had no value. | Define it in `variables`, or fix the `extract` that should have set it. |
| `script` | A before or after script failed. | Read `failure.reason`; fix the script. |
| `configuration` | The check cannot run as written (a skipped check is this class). | Run `stainlex monitor run <check> --format json` (the next command `explain` prints) and read `diagnostics[]`; fix the file it names. |

## 6. Fix and run again

1. Run with `--format json`, save the report, run `explain` on it.
2. Edit the one check file it names. Change as little as possible.
3. Run just that check: `stainlex monitor run health --no-notify`.
4. Repeat until the exit code is 0. Do not loosen an assertion to make a real failure go away; report the API change
   instead.

## 7. Schedule it

Each check's `schedule` says when it is due; something must start `monitor run`: CI, the daemon or a [serverless runner](monitor-serverless.md).

### In CI

```sh
stainlex monitor init --ci github
stainlex monitor init --ci gitlab
```

`init` writes one workflow and never overwrites a file (`Monitor/InitTargetExists`). `--output <file>` chooses the
path (GitLab default: `stainlex-monitor.gitlab-ci.yml`); `--dir <dir>` names the check directory. The GitHub workflow is `.github/workflows/stainlex-monitor.yml`; the
GitLab output is a job to paste into `.gitlab-ci.yml`. Each runs on a schedule, keeps the state file in the CI cache,
runs `monitor run --due --runner-interval 5m`, and uploads the HTML run report as an artifact (`stainlex-monitor-report`
on GitHub, 7 days). It installs with the `npx` line from section 1 and runs `monitor setup` first, caching `.stainlex/cache`.

On GitLab, pasting the job is not enough: create a pipeline schedule in the project's CI/CD settings, and set the job's
`STAINLEX_MONITOR_RUNNER_INTERVAL` variable to that schedule's interval. Without the schedule nothing runs.

Add every secret the checks use (`{{env.NAME}}`) to the CI system's secrets under the same name. CI schedulers run at
most every 5 minutes, so a check scheduled below that raises `Monitor/ScheduleBelowRunnerMinimum`.

### With the daemon

```sh
stainlex monitor daemon
stainlex monitor daemon --dir monitors --state .stainlex/monitor-state.json --environment production --label nightly
```

One long-running process runs each check at its fire time, until the first SIGINT or SIGTERM. Flags: `--dir`, `--state`,
`--environment`, `--label`, `--location`, `--history`, `--dashboard`, `--no-excerpts`, `--concurrency`. There is no `--no-notify`: the daemon always posts to Slack.

- **First run.** A check the state file does not know runs at once, when the daemon starts. One it knows runs when its
  schedule is next due after its last run; one that is overdue runs at once. Nothing is printed before the first run ends.
- **Output.** One line per completed run on stdout. `stainlex --format jsonl monitor daemon` prints each run's report as
  one JSON line; any other accepted format prints a summary line (`junit` is refused).
- **A failed pass** (an unwritable state file, an unreadable check directory) prints one `error: ...` line on stderr. The
  daemon goes on after 60 seconds; only a stop ends it.
- **Overlap.** A check still running when it falls due again is not started twice. The skipped fires are reported as
  "skipped N scheduled runs" (`overlapSkipped` in the report, and in the Slack text and HTML report), not as missed
  runs.
- **Reports.** Each run's HTML report goes in `<state dir>/reports/`; the newest 20 are kept.
- **Long runs.** A run longer than 15 seconds stores its finished checks every 15 seconds and sends their alerts at its end. If it dies first, `lastTold` in the state marks each change nobody was told: that check is due at once, and the next run sends the alert.
- **Stopping.** Press Ctrl+C, or send SIGINT or SIGTERM to the `stainlex` process (`docker stop` does): it exits 130 or 143. Under
  `npx`, Ctrl+C in the terminal works too, but a signal sent to the `npx` process alone does not reach stainlex, which
  then runs on. So under a supervisor or `timeout`, install the CLI and start `stainlex` itself. An interrupt before any Slack message is accepted sends nothing and writes nothing more. Once Slack accepted a message, the run still writes its state and report, so a restart does not alert again.

### The missed-run blind spot

Missed runs are reported by the next run that happens. If the scheduler stops for good, nothing runs and **nothing is
sent**: stainlex cannot alert on its own silence. GitHub, for one, disables scheduled workflows in a public repository
after 60 days without repository activity. Watch for the schedule itself stopping (for example, by checking the
workflow's last run date), and do not read silence as health. Set a `heartbeat` in `monitors/config.yml` so a service you choose alerts when the pings stop ([the heartbeat](monitor-history-alerts-conditions.md#the-heartbeat)).

## 8. Import from Runscope, and generate starter checks

```sh
stainlex monitor import runscope export-1.json export-2.json
stainlex monitor import runscope --dry-run export-1.json
stainlex monitor import runscope --bucket abcd1234 --token-env RUNSCOPE_ACCESS_TOKEN
```

`import runscope` converts Runscope export files, or with `--bucket <key>` pulls the bucket through the Runscope API.
The token is read from the environment variable named by `--token-env` (default `RUNSCOPE_ACCESS_TOKEN`); export it
first, and never put it in a file. Other flags: `--api-url <url>`, `--out <dir>` (default `monitors`) and `--dry-run`
(list the files that would be written and write none). It writes check files and `runscope-import-report.md`, and never
overwrites (`Monitor/ImportTargetExists`). Read the report: it lists what converted, what changed, what needs
attention, and which secrets were moved to `{{env.NAME}}` references (names only, never values). Scripts run in
stainlex's own sandbox, not Runscope's engine, so they may behave differently.

```sh
stainlex monitor generate
stainlex monitor generate --out monitors/generated --dry-run
```

`generate` writes starter checks from the SDK model: one file per top-level resource, with a status assertion and
`matchesSchema` on each `list` or `retrieve` call, scheduled every 5 minutes. It needs the spec and config. Methods it
cannot write a step for are left out and named (`Monitor/GenerateMethodSkipped`). Credentials are written only as
`{{env.NAME}}` references. The output is the same on every run.

## 9. The Monitor diagnostics

Every `Monitor/*` code, with its fix. Errors fail the run (exit 1); warnings are reported and the run goes on. The history, alert, heartbeat, quorum and condition codes are on [monitor-history-alerts-conditions](monitor-history-alerts-conditions.md#the-monitor-diagnostics-of-history-alerts-and-conditions).

| Code | Severity | Fix |
|---|---|---|
| `Monitor/CheckFileInvalid` | Error | The file is not valid YAML or breaks the schema, or a `baseUrl` holds another template than `{{env.NAME}}` or gives no http address. Read the path and rule in the message, and check against `stainlex monitor schema`. |
| `Monitor/CheckNameDuplicate` | Error | Two files declare the same `name`. Rename the second. |
| `Monitor/JsonPathUnsupported` | Error | A `path` uses more than `$`, `.name`, `['name']`, `[n]`, `[-n]`. Rewrite it with those. |
| `Monitor/ScheduleInvalid` | Error | `every` or `cron` does not parse or is out of range. Use `1m` to `1d`, or five UTC cron fields. |
| `Monitor/OperationUnknown` | Error | `call` names no SDK method. Use the nearest name the message gives. |
| `Monitor/OperationNotFound` | Warning | A `request` step with `matchesSchema` matches no path in the spec. Fix the `method` and `path`, or drop `matchesSchema`. |
| `Monitor/ApiModelUnavailable` | Error | `call` or `matchesSchema` needs the SDK model, and no spec and config could be loaded. Pass `--spec` and `--config`, or run from the project. |
| `Monitor/ResponseSchemaMissing` | Warning | The spec has no JSON schema for the status received. The assertion is skipped, not passed. Add the response schema to the spec. |
| `Monitor/EnvironmentVariableMissing` | Error | A `{{env.NAME}}` is not set or empty, and the check is skipped. Export it, or add the CI secret: GitHub passes a secret it does not have as an empty text. |
| `Monitor/EnvironmentUnknown` | Error | The check's `environment:` or `--environment` is in neither `environments.yml` nor the SDK model, and the check is skipped. Fix the spelling, or add the environment to `environments.yml`. |
| `Monitor/LiteralSecret` | Warning | A literal secret sits where a secret belongs. Replace it with `{{env.NAME}}` and rotate the exposed value. |
| `Monitor/SlackWebhookMissing` | Error | `slack.webhook` is not exactly `"{{env.NAME}}"`. Write it that way and export the URL. |
| `Monitor/StateUnreadable` | Warning | The state file exists but does not parse. It is treated as empty; delete it or let the next run rewrite it. |
| `Monitor/ScheduleBelowRunnerMinimum` | Warning | A check is scheduled below the CI runner's 5 minutes. Use `5m` or more, or use the daemon. |
| `Monitor/InitTargetExists` | Error | `init` would overwrite a file. Pass another `--output`, or delete the file on purpose. |
| `Monitor/ImportFileInvalid` | Error | An import file is not JSON or not a Runscope export. Re-export it. |
| `Monitor/ImportTargetExists` | Error | `import` or `generate` would overwrite a file. Pass another `--out`, or remove the old file on purpose. |
| `Monitor/RunscopeRequestFailed` | Error | The Runscope API gave no answer, an error status or an unexpected body. Check the token, the bucket key, `--api-url` and the network. |
| `Monitor/RunscopeTokenMissing` | Error | `--bucket` found no token in the `--token-env` variable. Export the token in that variable. |
| `Monitor/ReportFileUnwritable` | Error | The HTML run report could not be written. Make the `--report-file` directory writable, or pass `--no-report-file`. The results and state are kept. |
| `Monitor/GenerateMethodSkipped` | Warning | `generate` left out a `list` or `retrieve` method it could not write a step for. Write that check by hand. |

## 10. The whole loop, in order

1. Install (section 1) and export the secrets the checks name.
2. `stainlex monitor schema` to see the format; write `monitors/<name>.monitor.yml`.
3. `stainlex --format json monitor run --no-notify > report.json`; read `isFailing` and the failed steps.
4. `stainlex monitor explain report.json`; fix; run that one check again until it exits 0.
5. `stainlex monitor init --ci github` (or the daemon); add the secrets to CI.
6. Remember the blind spot: check now and then that the schedule is still firing.
