---
title: stainlex monitor import runscope
description: "Convert Runscope export files, or a bucket pulled through its API."
order: 4
group: Monitor
---

# stainlex monitor import runscope

<!-- generated:start -->
Convert Runscope (sold today as BlazeMeter API Monitoring) export files, or a bucket pulled read-only through the Runscope API, into check files and an import report. Use it once, when you move your API checks from Runscope. It never overwrites a file. Secrets move to `{{env.NAME}}` references.

**Usage**

```sh
stainlex monitor import runscope [files...] [flags]
```

**Arguments**

- `files`: Runscope export files to read

**Flags**

- `--bucket <key>`

  the key of the Runscope bucket to pull through the API, using the token from --token-env

- `--token-env <NAME>`

  the variable that holds the Runscope token (default: `RUNSCOPE_ACCESS_TOKEN`)

- `--api-url <url>`

  the Runscope API's base URL (default: `https://api.runscope.com`)

- `--out <dir>`

  the directory the check files and the report go under (default: `monitors`)

- `--dry-run`

  list the files that would be written and write none

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `monitor_import_runscope` tool of [`stainlex mcp`](mcp.md), served with `--allow write --toolsets monitor`.
<!-- generated:end -->

## Rules

- Requires one or more export files, or `--bucket`. With neither, the command is a usage error.
- `--bucket` requires a token in the variable that `--token-env` names. That is `RUNSCOPE_ACCESS_TOKEN` by default. Without it you get a usage error.
- Requires every named file to be a Runscope export. A file that is not one is a `Monitor/*` failure, not a usage error.
- Refuses the whole batch when any target file already exists. It writes nothing, also under `--dry-run`.
- With `--dry-run` it prints `Would write <path>` lines and the import report. It writes no file, and not the report either.
- Writes `environments.yml` and `runscope-import-report.md` under `--out`, next to one `<test>.monitor.yml` per test.
- Converts a Runscope `condition` step to a condition block (`if` and `steps`). A comparison the mapping page does not confirm is reported as `withChanges`.
- Marks everything it cannot convert in the check file, instead of leaving it out: an `unconverted` step where a step was, and an `unconverted:` list on the check for settings. Every item the report lists as manual has exactly one marker, and the report's "Markers written" section lists each with its file and line. A marker is never run: it is skipped with `Monitor/StepUnconverted` (a Warning) or `Monitor/CheckUnconverted` (a Note), and a check made only of markers is skipped, which fails the run. See [Skip API monitor steps with conditions](../guides/monitor-conditions.md).
- Pass the exported `tests.json`, the environment files and `schedules.json` as `[files...]`.

## Examples

Look first. A dry run writes nothing:

```sh
$ stainlex monitor import runscope export/tests.json export/environments/shared.json export/environments/production.json --dry-run
Would write monitors/cart-lifecycle.monitor.yml
Would write monitors/payment-flow.monitor.yml
Would write monitors/order-history.monitor.yml
Would write monitors/catalogue.monitor.yml
Would write monitors/environments.yml
Would write monitors/runscope-import-report.md
# Runscope import report

Imported 2026-12-14 by stainlex 0.0.0 from export/tests.json, environments/shared.json, environments/production.json.

| Test | Steps | Converted | With changes | Manual | Unchanged % |
|---|---|---|---|---|---|
| cart-lifecycle | 8 | 8 | 0 | 0 | 100.0% |
| catalogue | 8 | 8 | 0 | 0 | 100.0% |
| order-history | 6 | 6 | 0 | 0 | 100.0% |
| payment-flow | 8 | 8 | 0 | 0 | 100.0% |

## Converted
- import settings: No cookies carry across steps, as in stainlex. — `/environments/0/preserve_cookies`
…
```

Write the files, then run the same command again:

```sh
$ stainlex monitor import runscope export/tests.json export/environments/shared.json export/environments/production.json
Wrote monitors/cart-lifecycle.monitor.yml
Wrote monitors/payment-flow.monitor.yml
Wrote monitors/order-history.monitor.yml
Wrote monitors/catalogue.monitor.yml
Wrote monitors/environments.yml
Wrote monitors/runscope-import-report.md
$ stainlex monitor import runscope export/tests.json export/environments/shared.json export/environments/production.json
error Monitor/ImportTargetExists
  cart-lifecycle.monitor.yml already exists and was not overwritten. Move it or choose another directory.
…
```

Pull a bucket with no token set:

```sh
$ stainlex monitor import runscope --bucket checkout
error Monitor/RunscopeTokenMissing
  No Runscope token was found: set the RUNSCOPE_ACCESS_TOKEN environment variable.
```

Name neither files nor a bucket:

```sh
$ stainlex monitor import runscope
error: Name the Runscope export files to read, or a bucket to pull with --bucket <key>.
```

It exits 2 and writes nothing.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The check files and the report were written, or listed under `--dry-run`. |
| 1 | A `Monitor/*` error, such as `Monitor/ImportTargetExists`, or a file that is not a Runscope export. |
| 2 | Invalid usage: no files and no `--bucket`, or a missing token. |
| 3 | An internal fault in stainlex. |

## Alert channels

The import turns an environment's notification settings into alert channels in `monitors/config.yml`:

- A webhook becomes a signed webhook channel and a PagerDuty integration a PagerDuty channel. Each secret is a `{{env.RUNSCOPE_<ENVIRONMENT>_...}}` reference; the URL and routing key are never copied. The report names the variables to set.
- The first Slack integration stays the check's `slack:` route, as before.
- Email recipients are never turned into a channel: Runscope holds no sender address, so they are a `manual` item, and you add the email channel by hand with your own SMTP URL as `{{env.NAME}}`.
- A channel is written only when a written check runs in its environment, and that check lists it in `alerts:`. An unused channel is reported and left out.
- When `monitors/config.yml` exists it is never overwritten: the report has an "Add to config.yml" block to paste under `channels:`. Two environments of one name that define a channel differently keep the first, and the report says so.
- `regions` and `remote_agents` are `manual` items, as a check runs from one location.

The field shapes of Runscope's emails, webhooks and PagerDuty integrations are UNCONFIRMED until a real export is checked. See [Send API monitor alerts](../guides/monitor-alert-channels.md#channels-from-a-runscope-import).

## JSON output

`--format json` prints the write outcome `{plannedPaths, writtenPaths, diagnostics, isFailing}`, plus `reportText` and `fidelity`, a list of `{test, steps, unchanged, withChanges, manual}`. Paths carry the `--out` prefix as you gave it. An import that stops early (a missing token, a failed request, a file that is not an export) prints the same document with no paths and the reason in `diagnostics`. There is no published schema.

## See also

- [Migrate Runscope tests to stainlex monitor](../quickstarts/migrate-from-runscope.md)
- [Migrate from Runscope in 10 minutes](../../../wiki/04-migration/runscope-migration-guide.md)
- [What each Runscope field becomes](../../../wiki/04-migration/runscope-mapping.md)
- [Skip API monitor steps with conditions](../guides/monitor-conditions.md)
- [`monitor run`](monitor-run.md), [`monitor init`](monitor-init.md)

