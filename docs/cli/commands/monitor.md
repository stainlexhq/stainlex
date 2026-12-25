---
title: stainlex monitor
description: "Run API checks against your SDK and its API."
order: 1
group: Monitor
---

# stainlex monitor

<!-- generated:start -->
Run API checks against your SDK and its API. A check is a short YAML file of steps that call your API and assert on the answers. Use the subcommands to write, run, schedule and explain checks.

**Usage**

```sh
stainlex monitor <command>
```

**Subcommands**

- [`stainlex monitor run`](monitor-run.md): Run the checks once, post to Slack and write the state file.
- [`stainlex monitor daemon`](monitor-daemon.md): Run every check when it is due, until interrupted.
- [`stainlex monitor serve`](monitor-serve.md): Serve POST /run, which runs the due checks once (Cloud Run).
- [`stainlex monitor init`](monitor-init.md): Write the deploy files that run the checks on a schedule, never over a file.
- [`stainlex monitor import`](monitor-import.md): Convert Runscope tests to check files, never over a file.
- [`stainlex monitor generate`](monitor-generate.md): Write starter checks from the SDK model, never over a file.
- [`stainlex monitor bundle`](monitor-bundle.md): Write a deployable bundle of the checks for a serverless runner, never over a file.
- [`stainlex monitor setup`](monitor-setup.md): Download the pinned Deno and cache the script libraries, so monitor run works offline.
- [`stainlex monitor explain`](monitor-explain.md): Explain each failed check of a run report and say what to run next.
- [`stainlex monitor schema`](monitor-schema.md): Print the bundled check-file JSON schema.
- [`stainlex monitor dashboard`](monitor-dashboard.md): Write a static dashboard site from the run history.

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** not served over MCP, because it only groups its subcommands.
<!-- generated:end -->

## Rules

- Checks live in `monitors/`, one file per check, named `<name>.monitor.yml`.
- `monitor run`, `monitor daemon` and `monitor init` require the check directory to exist. Name another one with `--dir`.
- `--format junit` works on `monitor run` only. `--format jsonl` works on `monitor daemon` only.
- Every command that writes files refuses to overwrite one. Move or delete the file first.
- `monitor generate` and `monitor bundle` build the SDK model, so they need a config and a spec.

## Examples

Show the subcommands:

```sh
$ stainlex monitor --help
Usage: stainlex monitor [options] [command]

Run API checks against your SDK and its API.

Options:
  -h, --help                display help for command

Commands:
  run [options] [names...]  Run the checks once, post to Slack and write the
                            state file.
  daemon [options]          Run every check when it is due, until interrupted.
  serve [options]           Serve POST /run, which runs the due checks once
                            (Cloud Run).
  init [options]            Write the deploy files that run the checks on a
                            schedule, never over a file.
  import                    Convert Runscope tests to check files, never over a
                            file.
  generate [options]        Write starter checks from the SDK model, never over
                            a file.
  bundle [options]          Write a deployable bundle of the checks for a
                            serverless runner, never over a file.
  setup [options]           Download the pinned Deno and cache the script
                            libraries, so monitor run works offline.
  explain <report>          Explain each failed check of a run report and say
                            what to run next.
  schema [options]          Print the bundled check-file JSON schema.
  help [command]            display help for command
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The command succeeded. |
| 1 | `run`: a check failed, an alert message was not delivered, or a `Monitor/*` error was raised. `init`, `import runscope`, `generate` and `bundle`: a `Monitor/*` error. `setup`: a `Monitor/Deno*` diagnostic. |
| 2 | Invalid usage: a bad flag value, a missing check directory, missing input. |
| 3 | An internal fault in stainlex. |
| 130, 143 | Interrupted by SIGINT or SIGTERM. |

## See also

- [API monitoring CLI quickstart](../quickstarts/monitor.md)
- [`monitor run`](monitor-run.md), [`monitor generate`](monitor-generate.md), [`monitor init`](monitor-init.md)
- [stainlex monitor, a guide for AI agents](../../agents/monitor.md)
- [Run your monitor off your production cloud](../../agents/monitor-off-production-cloud.md)
