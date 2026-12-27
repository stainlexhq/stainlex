---
title: Upgrade to stainlex 0.4
description: "What changed in stainlex 0.4.0: only stainlex.yml is read. Run stainlex init once to move your stainless.yml, or pass --config to keep building. A config with mcp_server now gets an MCP server."
order: 8
group: Reference
---

# Upgrade to stainlex 0.4

Stainlex builds SDKs from an OpenAPI spec and one config file. Up to 0.3 that file could be called `stainless.yml`, the
name the Stainless SDK generator uses. From 0.4.0 it is always `stainlex.yml`.

**One command fixes an upgrade.** In the directory that holds your `stainless.yml`, on a clean git checkout (for a config you name with a folder,
add it: `init --config api/stainless.yml`):

```sh
npx @stainlex/cli@latest init
```

It renames the files with `git mv`, checks the result, and prints the commands that undo it. Review the change and commit
it. The format is the same, so the SDKs you build stay the same: only `config_hash` in `.stats.yml` changes, because it is
the hash of the config file.

## If your config enables cli, docs or openapi

Up to 0.3, `targets.cli`, `targets.docs` and `targets.openapi` were ignored. From 0.4 they are built, so `init` sets them up,
and your SDKs still build:

- **`cli`, `docs` and `openapi`** get an output path in `.stainlex/workspace.json`, such as `sdks/docs`. The next build writes
  them.
- **A `cli` that cannot be built** gets `skip: true` instead, because there is no `targets.go`, or no repository for its Go
  module. A warning says what to add before you remove it.

`stainlex migrate` shows all of this before anything changes. To leave a target out, set `skip: true` on it yourself. `init`
changes nothing in a project that is set up already: there, add the output path or `skip: true` by hand.

## What breaks

| Before 0.4 | From 0.4.0 | What to do |
|---|---|---|
| `stainless.yml` and `*.stainless.yml` were read. | A run that finds only these stops with `Migration/NotMigrated`. | Run `stainlex init`. |
| `.stainless/workspace.json` and `stainless-workspace.json` were read. | Only `.stainlex/workspace.json` is. | Run `stainlex init`: it moves the file and corrects its paths. |
| `stainless.yml` beside `stainlex.yml` was refused as ambiguous. | `stainlex.yml` is read, and the leftover is the error `Migration/LeftoverStainlessFile`. | Move any change you still need into `stainlex.yml`, then `git rm` the leftover. |
| `targets.cli`, `targets.docs` and `targets.openapi` were ignored, with a warning. | stainlex builds them. One without an `output_path`, or a CLI without a Go SDK, stops the build of every target. | Run `stainlex init`: see [above](#if-your-config-enables-cli-docs-or-openapi). It changes nothing in a project that is set up already: there, add the output path or `skip: true` by hand. |
| `init` wrote `stainlex.init.yml` beside an existing config. | It never does. In a project that is set up it changes nothing. | Delete a `stainlex.init.yml` you no longer need. |
| `--format json` printed `schemaVersion: 7`. | It prints `schemaVersion: 8`. | Update scripts that check the number. `stainlex schema --result` prints the new schema. |

## If your config has `mcp_server`

Up to 0.3, `targets.typescript.options.mcp_server` (or the same key under `targets.node`) did nothing but raise the error
`Config/NotYetHonoured`. From 0.4.0 it writes an [MCP server](../targets/mcp-server.md) into your SDK.

- **The SDK gains a folder,** `packages/mcp-server`. Its README, `jest.config.ts` and two of its scripts change with it. The
  code in `src/` stays the same.
- **The error is gone,** so a build that had no other error now exits 0. If you ignore `Config/NotYetHonoured` for this key
  under `diagnostics.ignored`, delete that entry.
- **A setting that cannot work is an error.** With both tools off, the build raises `MCP/NoToolsEnabled`. With
  `oauth_resource_metadata` and an API that takes no bearer token, it raises `MCP/OAuthWithoutBearer`. With a Cloudflare
  Worker and an `oauth_authorization_flow` nobody could sign in with, it raises `MCP/OAuthFlowUnusable`. The SDK is still
  written, and the build exits 1. That is also so for a config that ignored `Config/NotYetHonoured` and exited 0 before.
- **A setting that only one part of the server needs leaves that part out,** with the warning `Unsupported/Skipped`, and the
  SDK is written. Of two methods with one `tool_name`, the server has the first. A `publish.docker` that is no image name
  gives no Docker image, nor does one whose `release_environment` differs from that of `publish.npm` with a token. A credential without `read_env` gives no server, because nothing could fill it. The warning names
  the key to correct.
- **The build checks the server.** The first time, it downloads npm packages into the stainlex cache. Where it cannot, as with
  `--offline` or a cache folder it may not write to, it prints a warning that the server was not checked, and the SDK is
  written.
- **Files in `mcp_server.publish.github.release_assets`** are attached to the SDK's release.

To keep the SDK as it was, set `mcp_server: false` or delete the key.

## In CI

- **A step that names the file.** Change `--config stainless.yml` to `--config stainlex.yml` in the same commit as the
  move. In the stainlex GitHub Action, change `config_path` the same way. A step you miss stops and prints the new option.
- **An SDK repository that fetches your config.** Its release workflow names the file with `config_path`. Change that too.
- **Breaking-change checks need no change.** `stainlex diff` and the action's preview still read `stainless.yml` in a
  revision from before the move, so the pull request that moves the files is checked as usual.
- **Cache only what stainlex writes.** Commit `.stainlex/workspace.json`. Cache `.stainlex/cache` and
  `.stainlex/monitor-state.json`, never the whole `.stainlex/` directory: a restored cache would put back an old
  workspace file.

## If you cannot move yet

Name the old file, and it is read as before, with one warning:

```sh
stainlex --config stainless.yml build
```

In the action, set `config_path: stainless.yml`. While you name the old config, the spec and output paths in
`.stainless/workspace.json` are read too.

## See also

- [Move from Stainless](quickstarts/migrate-from-stainless.md): the whole move, for someone new to stainlex
- [`stainlex init`](commands/init.md) and [`stainlex migrate`](commands/migrate.md), which previews what `init` does
- [Troubleshooting](troubleshooting.md)
