---
title: stainlex monitor schema
description: "Print the bundled check-file JSON schema."
order: 12
group: Monitor
---

# stainlex monitor schema

<!-- generated:start -->
Print the JSON Schema of a check file. With `--report`, print the schema of the run report instead; with `--settings`, the schema of the optional settings file, `monitors/config.yml`. Use it to validate checks and settings in your editor, or the output of `monitor run --format json`.

**Usage**

```sh
stainlex monitor schema [flags]
```

**Flags**

- `--report`

  print the run report's schema instead

- `--settings`

  print the settings file's (config.yml) schema instead

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `monitor_schema` tool of [`stainlex mcp`](mcp.md), served with `--toolsets monitor`.
<!-- generated:end -->

## Rules

- `--report` prints the run report's schema. It is what `monitor run --format json` prints and `monitor explain` reads.
- `--settings` prints the schema of `monitors/config.yml`: named alert `channels` (each exactly one of `slack`, `email`, `pagerduty` or `webhook`, plus `default`), `heartbeat`, `history` and `quorum`. Every secret-bearing value (`webhook`, `smtp`, `routingKey`, `url`, `secret`, the heartbeat URLs) must be exactly `{{env.NAME}}`; the loader refuses anything else with `Monitor/LiteralSecret`. A check picks channels with `alerts:`. `history.keepDays` is 1 to 400, `history.failureDetailKept` is 0 to 1000 and `quorum.minFailingLocations` is 1 to 19. Every object is closed: a misspelt key is an error, not ignored. See [Send API monitor alerts](../guides/monitor-alert-channels.md).
- `--report` and `--settings` cannot be given together (exit 2).
- `--format` has no effect. The output is always JSON.

## Examples

Print the check-file schema (16 804 bytes):

```sh
$ stainlex monitor schema
{"type":"object","additionalProperties":false,"required":["name","steps"],"properties":{"name":{"type":"string","pattern":"^[a-z0-9][a-z0-9-]*$"},"description":{"type":"string"},"environment":{"type":"string",…
```

Print the run-report schema (8 895 bytes). Its `required` list is `schemaVersion`, `label`, `startedAt`, `finishedAt`, `isFailing`, `checks`, `notifications`, `diagnostics`, and `schemaVersion` is the constant `1`:

```sh
$ stainlex monitor schema --report
```

Print the settings-file schema (3 890 bytes):

```sh
$ stainlex monitor schema --settings
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The schema was printed. |
| 2 | `--report` and `--settings` were both given. |

## JSON output

The output is JSON Schema.

## See also

- [`monitor run`](monitor-run.md)
- [`monitor explain`](monitor-explain.md)
- [Keep API monitor run history and write a dashboard](../guides/monitor-history-and-dashboard.md)
- [stainlex monitor, a guide for AI agents](../../agents/monitor.md)
