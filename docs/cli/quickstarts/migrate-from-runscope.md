---
title: Migrate Runscope tests with the CLI
description: "Migrate Runscope tests (now BlazeMeter API Monitoring) to stainlex monitor: export a bucket, convert it with the CLI and run the checks."
order: 4
group: Quickstarts
---

# Migrate Runscope tests to stainlex monitor

Runscope is sold today as BlazeMeter API Monitoring, by Perforce. This page shows how to migrate Runscope tests to stainlex checks. You need
Node 24 or later. Run each command with `npx @stainlex/cli`.

## 1. Look at what the import would write

Export each test from Runscope as JSON, with its environment files, into `export/`. Then do a dry run:

```sh
$ npx @stainlex/cli monitor import runscope export/tests.json export/environments/shared.json export/environments/production.json --dry-run
Would write monitors/token-then-resource.monitor.yml
Would write monitors/basic-auth-admin.monitor.yml
Would write monitors/header-secrets.monitor.yml
Would write monitors/environments.yml
Would write monitors/runscope-import-report.md
# Runscope import report

Imported 2026-12-14 by stainlex 0.0.0 from export/tests.json, environments/shared.json, environments/production.json.

| Test | Steps | Converted | With changes | Manual | Unchanged % |
|---|---|---|---|---|---|
| basic-auth-admin | 3 | 3 | 0 | 0 | 100.0% |
| header-secrets | 4 | 4 | 0 | 0 | 100.0% |
| token-then-resource | 4 | 4 | 0 | 0 | 100.0% |
…
```

It listed the files and wrote none. Read the report table: it shows, for each test, how many steps came across
unchanged.

You can skip the export. Set `RUNSCOPE_ACCESS_TOKEN` to your Runscope token and pass `--bucket <key>` instead of the
files. Without the token it stops:

```sh
$ npx @stainlex/cli monitor import runscope --bucket checkout
error Monitor/RunscopeTokenMissing
  No Runscope token was found: set the RUNSCOPE_ACCESS_TOKEN environment variable.
```

## 2. Migrate the Runscope tests

```sh
$ npx @stainlex/cli monitor import runscope export/tests.json export/environments/shared.json export/environments/production.json
Wrote monitors/token-then-resource.monitor.yml
Wrote monitors/basic-auth-admin.monitor.yml
Wrote monitors/header-secrets.monitor.yml
Wrote monitors/environments.yml
Wrote monitors/runscope-import-report.md
```

It wrote one check per test, the environments, and the report. It never overwrites a file. It moved secrets to
`{{env.NAME}}` references, and the report names each one. Here they are `RUNSCOPE_AUTHORIZATION`,
`RUNSCOPE_BASIC_AUTH_ADMIN_STEP_0_BASIC_AUTH`, `RUNSCOPE_CLIENT_SECRET` and more, so export each one the report names.
The imported `monitors/environments.yml` keeps the export's host, `https://auth.monitor.invalid` for this bucket. Edit
each `baseUrl` to your API's real address.

## 3. Run the checks

```sh
$ npx @stainlex/cli monitor run
PASS basic-auth-admin (30 ms)
PASS header-secrets (32 ms)
PASS token-then-resource (33 ms)
3 of 3 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed
```

This output is real. It ran the three imported checks, with every variable exported, against a local server that
replays the bucket's recorded responses, so `baseUrl` there was a loopback address. The command exits 1 when a check
fails. If a variable is missing, the check is skipped and the run exits 1:

```sh
$ npx @stainlex/cli monitor run
SKIP basic-auth-admin (0 ms)
error Monitor/EnvironmentVariableMissing monitors/basic-auth-admin.monitor.yml:1:1
  Check "basic-auth-admin" uses {{env.RUNSCOPE_BASIC_AUTH_ADMIN_STEP_0_BASIC_AUTH}}, which is not set or empty; the check is skipped.
…
0 of 3 checks passed, 0 failed, 3 skipped; Slack: 0 sent, 0 failed
```

To get Slack alerts, export your webhook URL where the checks' `slack.webhook` reads it.

## 4. Run them in CI

```sh
$ npx @stainlex/cli monitor init --target github
Wrote .github/workflows/stainlex-monitor.yml
```

This wrote a GitHub Actions workflow with a cron schedule. Add your secrets to the repository, then commit the workflow.

## Next steps

- [`monitor import runscope`](../commands/monitor-import-runscope.md): every option and exit code.
- [`monitor run`](../commands/monitor-run.md) and [`monitor init`](../commands/monitor-init.md).
- [Migrate from Runscope in 10 minutes](../../../wiki/04-migration/runscope-migration-guide.md): the full guide.
- [What each Runscope field becomes](../../../wiki/04-migration/runscope-mapping.md)
