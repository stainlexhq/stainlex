---
title: "CLI FAQ: common questions about stainlex"
description: "CLI FAQ for stainlex: short answers on installing the CLI, the SDK generator and monitor commands, config, exit codes, CI use and open-source licensing."
order: 7
group: Reference
---

# CLI FAQ: common questions about stainlex

This CLI FAQ gives short answers about the stainlex SDK generator and its monitor commands: install, config, CI use, exit codes and licensing.

## Does stainlex send telemetry?

No. stainlex has no telemetry and no phone-home (principle P8). Only [`monitor setup`](commands/monitor-setup.md) uses the network, and it prints every URL before it fetches it.

## Does it work offline?

Yes. Everything runs offline except `monitor setup`. After one `monitor setup`, checks with scripts run offline too. Checks without scripts never need it. See [Troubleshooting](troubleshooting.md#you-are-offline).

## Why does it use Deno for scripts?

Check scripts run in a Deno sandbox with only the access the check needs. stainlex pins one Deno version and checks its download against a SHA-256, so every run uses the same runtime. See [`stainlex monitor setup`](commands/monitor-setup.md).

## Which operating systems and Node versions are supported?

Node 24.18 or later. Checks with scripts need a pinned Deno build: Windows x64, Linux x64, and macOS on Intel or Apple silicon. See [Install](index.md#install) and [`stainlex monitor setup`](commands/monitor-setup.md).

## How do I update?

If you installed it globally, run `npm i -g @stainlex/cli@latest`. With `npx`, use `npx @stainlex/cli@latest`, because `npx` can reuse a cached copy.

## How do I pin a version in CI?

Name the version in the command: `npx @stainlex/cli@<version> monitor run`, with the version from `npm view @stainlex/cli version`. Then CI runs the same CLI until you change it. See [Troubleshooting](troubleshooting.md#npx-runs-an-old-version).

## Can I use it without Stainless?

Yes. Write a `stainless.yml` and an OpenAPI spec, or run [`stainlex init`](commands/init.md) to guess a first config from the spec. You do not need a Stainless account or service.

## Does stainlex change my `stainless.yml`?

No. It reads your config as it is and never rewrites it. Your custom code is never lost either (principle P5). [`stainlex adopt`](commands/adopt.md) writes only in a scratch clone until you ask it to push. `migrate --write` is the one command that rewrites the config, and only when you pass the flag. See [`stainlex migrate`](commands/migrate.md).

## Where are reports written?

`monitor run` writes an HTML report to `.stainlex/monitor-report.html` and its state to `.stainlex/monitor-state.json`. `--report-file` and `--state` change the paths. See [`stainlex monitor run`](commands/monitor-run.md).

## How do I get JSON output, and what is its schema?

Add `--format json`. `stainlex schema --result` prints the schema of the result documents, and `stainlex monitor schema --report` prints the schema of a monitor run report. See [Output formats](output-formats.md).

## What does each exit code mean?

0 is success, 1 is a diagnostic at or above `--fail-on` or a failed step, 2 is invalid usage, and 3 is an internal fault. See [Exit codes](exit-codes.md).

## Is the npm package of my SDK public?

The first publish with `bin/publish-npm` and an `NPM_TOKEN` creates a public package. For a private one, set `"publishConfig": { "access": "restricted" }` in the SDK's `package.json` before that. With a `publishConfig` of your own, always set its `access` for a new package with a scope: the script then names none. Without a `publishConfig`, later publishes never change who can see the package.

A package in a folder of a monorepo needs its own `repository.directory` in `package.json`; the script fills in only a missing `repository`, without a directory.

## How do I report a bug?

Open an issue at <https://github.com/stainlexhq/stainlex/issues>. Say which command you ran, the output, and the output of `--version`. For exit 3, add the stack trace from `--debug`.

## What licence is it under?

AGPL-3.0-or-later, with an output exception: the SDKs you generate are yours, under your config's licence or Apache-2.0.

## Is there a hosted version?

Not yet. The stainlex site has a cloud waitlist, where you can join to hear first. The CLI runs on your machine and in your own CI today.
