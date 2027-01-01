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

Yes. Run [`stainlex init`](commands/init.md) beside your OpenAPI spec to guess a first `stainlex.yml`. You do not need a Stainless account or service.

## Does stainlex change my `stainless.yml`?

Once, when you ask it to. [`stainlex init`](commands/init.md) and `stainlex migrate --write` rename it to `stainlex.yml`, change the schema comment on its first line, and rename the old key `targets.node` to `targets.typescript`. They run only when git can restore the file, and they print the commands that undo it. No other command writes your config. Your custom code is never lost either: [`stainlex adopt`](commands/adopt.md) writes only in a scratch clone until you ask it to push.

## Where are reports written?

`monitor run` writes an HTML report to `.stainlex/monitor-report.html` and its state to `.stainlex/monitor-state.json`. `--report-file` and `--state` change the paths. See [`stainlex monitor run`](commands/monitor-run.md).

## How do I get JSON output, and what is its schema?

Add `--format json`. `stainlex schema --result` prints the schema of the result documents, and `stainlex monitor schema --report` prints the schema of a monitor run report. See [Output formats](output-formats.md).

## What does each exit code mean?

0 is success, 1 is a diagnostic at or above `--fail-on` or a failed step, 2 is invalid usage, and 3 is an internal fault. See [Exit codes](exit-codes.md).

## Is the npm package of my SDK public?

The first publish with `bin/publish-npm` and an `NPM_TOKEN` creates a public package. For a private one, set `"publishConfig": { "access": "restricted" }` in the SDK's `package.json` before that. With a `publishConfig` of your own, always set its `access` for a new package with a scope: the script then names none. Without a `publishConfig`, or an `access` in your npm config, later publishes never change who can see the package.

A package in a folder of a monorepo needs its own `repository.directory` in `package.json`; the script fills in only a missing `repository`, without a directory.

## How do I publish my SDK to JSR?

1. On [jsr.io](https://jsr.io/new), make the scope and the package. In the package's settings, link the SDK's GitHub repository.
2. Set `publish: { jsr: { package_name: "@acme/sdk" } }` in `targets.typescript`, and build. The SDK gets `jsr.json`, `bin/publish-jsr` and `.github/workflows/publish-jsr.yml`, which runs when a release is published.

It needs no secret. To publish with a token instead, add `use_access_token: true` and set the secret `JSR_TOKEN`. JSR takes no name without a scope: a name it refuses is the error `Publish/JsrPackageNameInvalid`.

## How do I report a bug?

Open an issue at <https://github.com/stainlexhq/stainlex/issues>. Say which command you ran, the output, and the output of `--version`. For exit 3, add the stack trace from `--debug`.

## What licence is it under?

AGPL-3.0-or-later, with an output exception: the SDKs you generate are yours, under your config's licence or Apache-2.0.

## Is there a hosted version?

Not yet. The stainlex site has a cloud waitlist, where you can join to hear first. The CLI runs on your machine and in your own CI today.
