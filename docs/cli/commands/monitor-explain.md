---
title: stainlex monitor explain
description: "Explain each failed check of a run report and say what to run next."
order: 11
group: Monitor
---

# stainlex monitor explain

<!-- generated:start -->
Read a report from `stainlex monitor run --format json`. For each failed check, print the failure class, the evidence, and the command to run next. Use it after a run that failed. The output is meant for an agent as much as for you.

**Usage**

```sh
stainlex monitor explain <report> [flags]
```

**Arguments**

- `report`: a report from monitor run --format json

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `monitor_explain` tool of [`stainlex mcp`](mcp.md), served with `--toolsets monitor`.
<!-- generated:end -->

## Rules

- Requires `<report>` to be a JSON file that `monitor run --format json` wrote. It is checked against the run-report schema.
- A file that is missing, not JSON, or not a run report is a usage error.
- Names each alert delivery that failed, after the checks, even when every check passed.
- Exits 0 even when it explains failures. It reports; it does not fail.

## Examples

Explain a report:

```sh
$ stainlex monitor explain run-report.json
orders: status, step 1 "GET http://127.0.0.1:4599/orders" failed: status equals 200: expected equals 200, got 500
  status equals 200: expected equals 200, got 500
  response status 500
  next: stainlex monitor run orders --format json
```

Print the same as JSON:

```sh
$ stainlex monitor explain run-report.json --format json
{
  "checks": [
    {
      "check": "orders",
      "failureClass": "status",
      "summary": "step 1 \"GET http://127.0.0.1:4599/orders\" failed: status equals 200: expected equals 200, got 500",
      "evidence": [ "status equals 200: expected equals 200, got 500", "response status 500" ],
      "nextCommand": "stainlex monitor run orders --format json"
    }
  ]
}
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The report was read, even when it holds failures. |
| 2 | The file is missing, is not JSON, or is not a stainlex run report. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{checks: [{check, failureClass, summary, evidence, nextCommand}], failedDeliveries: [...]}`, where each failed delivery is an entry of the report's `deliveries`. There is no published schema. The input follows the run-report schema that [`monitor schema`](monitor-schema.md) prints.

## See also

- [`monitor run`](monitor-run.md)
- [`monitor schema`](monitor-schema.md)
- [stainlex monitor, a guide for AI agents](../../agents/monitor.md)
