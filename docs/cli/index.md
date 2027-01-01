---
title: stainlex CLI reference
description: "Every stainlex command and flag, generated from the command line itself."
order: 1
---

# stainlex CLI reference

The stainlex CLI is a set of open-source tools for your API. It reads a `stainlex.yml` and an OpenAPI spec, and writes SDKs, an MCP server, a CLI and a docs site. It also checks your live API (`stainlex monitor`) and runs your status page (`stainlex status`). The config uses Stainless's format, and [`stainlex init`](commands/init.md) turns an existing `stainless.yml` into it once ([upgrading from 0.3](upgrade-to-0.4.md)). It can also adopt an SDK repository that Stainless generated, with its custom code intact.

## Install

```sh
npm i -g @stainlex/cli
```

Or run it without installing:

```sh
npx @stainlex/cli --help
```

The CLI needs Node 24.18 or later.

## Conventions

- Every command starts with `stainlex`. A command with subcommands, such as `workspace`, is a group: `stainlex workspace init`.
- [Global flags](global-flags.md) work before or after the command.
- Examples start with `$`. Output follows in its own block. `…` marks trimmed output.
- A command that finds nothing at or above `--fail-on` exits 0. See [Exit codes](exit-codes.md).
- `--format json` prints one document you can parse. See [Output formats](output-formats.md).
- Each command page lists Usage and Flags, which are generated from the command line itself, then Rules, Examples, Exit codes, JSON output and See also.

<!-- generated:start -->
### Get started

| Command | What it does |
|---|---|
| [`stainlex init`](commands/init.md) | Set stainlex up here: import an existing Stainless, Fern, Speakeasy or Mintlify project, or guess a config from the spec. |
| [`stainlex lint`](commands/lint.md) | Load the config and spec and print diagnostics only. |
| [`stainlex schema`](commands/schema.md) | Print the bundled config JSON schema. |
| [`stainlex spec`](commands/spec.md) | Print the spec after openapi.transforms. |
| [`stainlex explain`](commands/explain.md) | Explain a diagnostic code or a config key. |

### Build and release

| Command | What it does |
|---|---|
| [`stainlex build`](commands/build.md) | Build every enabled target and run its checks. |
| [`stainlex preview`](commands/preview.md) | Show what the working tree changes against a base: diagnostics delta, SDK diff and breaking changes. |
| [`stainlex diff`](commands/diff.md) | Diff the SDK public surface between two revisions of the spec and config. |
| [`stainlex release`](commands/release.md) | Show the release state of this repository. |
| [`stainlex release status`](commands/release-status.md) | Print the next version, the changelog preview and the maturity-ladder position. |
| [`stainlex docs`](commands/docs.md) | Write the docs site, serve it, and write it again on every change. |

### Migrate

| Command | What it does |
|---|---|
| [`stainlex migrate`](commands/migrate.md) | Preview moving an existing Stainless, Fern, Speakeasy or Mintlify project to stainlex.yml, and report how every key and spec extension is handled; --write applies it, the same as init. |
| [`stainlex adopt`](commands/adopt.md) | Adopt a Stainless-generated SDK repository: regenerate its baseline in a scratch clone, classify the drift, commit and verify the adoption, and with --push publish it (F46). |
| [`stainlex workspace`](commands/workspace.md) | Create or show the workspace file. |
| [`stainlex workspace init`](commands/workspace-init.md) | Write .stainlex/workspace.json in the current directory; never overwrites. |
| [`stainlex workspace status`](commands/workspace-status.md) | Print the workspace a run here would use. |

### Test

| Command | What it does |
|---|---|
| [`stainlex conformance`](commands/conformance.md) | Run the conformance scenarios against a target. |

### Monitor

| Command | What it does |
|---|---|
| [`stainlex monitor`](commands/monitor.md) | Run API checks against your SDK and its API. |
| [`stainlex monitor setup`](commands/monitor-setup.md) | Download the pinned Deno and cache the script libraries, so monitor run works offline. |
| [`stainlex monitor import`](commands/monitor-import.md) | Convert Runscope tests to check files, never over a file. |
| [`stainlex monitor import runscope`](commands/monitor-import-runscope.md) | Convert Runscope export files, or a bucket pulled through its API. |
| [`stainlex monitor generate`](commands/monitor-generate.md) | Write starter checks from the SDK model, never over a file. |
| [`stainlex monitor run`](commands/monitor-run.md) | Run the checks once, post to Slack and write the state file. |
| [`stainlex monitor daemon`](commands/monitor-daemon.md) | Run every check when it is due, until interrupted. |
| [`stainlex monitor serve`](commands/monitor-serve.md) | Serve POST /run, which runs the due checks once (Cloud Run). |
| [`stainlex monitor init`](commands/monitor-init.md) | Write the deploy files that run the checks on a schedule, never over a file. |
| [`stainlex monitor bundle`](commands/monitor-bundle.md) | Write a deployable bundle of the checks for a serverless runner, never over a file. |
| [`stainlex monitor explain`](commands/monitor-explain.md) | Explain each failed check of a run report and say what to run next. |
| [`stainlex monitor schema`](commands/monitor-schema.md) | Print the bundled check-file JSON schema. |
| [`stainlex monitor dashboard`](commands/monitor-dashboard.md) | Write a static dashboard site from the run history. |

### Postman

| Command | What it does |
|---|---|
| [`stainlex postman`](commands/postman.md) | Generate a Postman collection from your SDK and push it to Postman. |
| [`stainlex postman setup`](commands/postman-setup.md) | Install the pinned Postman converter into the stainlex cache, so postman generate works offline. |
| [`stainlex postman generate`](commands/postman-generate.md) | Write the Postman collection and its environment files from your SDK and spec, offline. |
| [`stainlex postman push`](commands/postman-push.md) | Upload the collection postman generate wrote into your Postman collection, keeping your team's edits. |

### Status

| Command | What it does |
|---|---|
| [`stainlex status`](commands/status.md) | Run a status page on your own host. |
| [`stainlex status init`](commands/status-init.md) | Set up a status page in this folder, never over a file. |
| [`stainlex status schema`](commands/status-schema.md) | Print the JSON schema of status.yml. |
| [`stainlex status serve`](commands/status-serve.md) | Run the admin and publish the page, until stopped. |
| [`stainlex status incident`](commands/status-incident.md) | Put an incident on the page, update it and resolve it. |
| [`stainlex status incident open`](commands/status-incident-open.md) | Put a new incident on the page. |
| [`stainlex status incident update`](commands/status-incident-update.md) | Add an update to an incident. |
| [`stainlex status incident resolve`](commands/status-incident-resolve.md) | Resolve an incident. |
| [`stainlex status incident list`](commands/status-incident-list.md) | List the incidents that are open or recent. |
| [`stainlex status incident show`](commands/status-incident-show.md) | Show an incident with its updates. |
| [`stainlex status draft`](commands/status-draft.md) | List the drafts of incidents, and publish or dismiss them. |
| [`stainlex status draft list`](commands/status-draft-list.md) | List the drafts that wait for a decision. |
| [`stainlex status draft publish`](commands/status-draft-publish.md) | Publish a draft as an incident. |
| [`stainlex status draft dismiss`](commands/status-draft-dismiss.md) | Dismiss a draft, which readers never see. |
| [`stainlex status downtime`](commands/status-downtime.md) | Plan downtime, move it, start it and end it. |
| [`stainlex status downtime add`](commands/status-downtime-add.md) | Plan downtime. |
| [`stainlex status downtime change`](commands/status-downtime-change.md) | Move a downtime, or make it longer or shorter. |
| [`stainlex status downtime start`](commands/status-downtime-start.md) | Start a planned downtime now. |
| [`stainlex status downtime finish`](commands/status-downtime-finish.md) | Finish a downtime that is running. |
| [`stainlex status downtime cancel`](commands/status-downtime-cancel.md) | Call a downtime off. |
| [`stainlex status component`](commands/status-component.md) | List the components of the page, and set the status of one. |
| [`stainlex status component list`](commands/status-component-list.md) | List the components with what they show. |
| [`stainlex status component set`](commands/status-component-set.md) | Set the status of a component, without an incident. |
| [`stainlex status hub`](commands/status-hub.md) | List other status pages on yours, add them and remove them. |
| [`stainlex status hub list`](commands/status-hub-list.md) | List the status pages of the hub with their states. |
| [`stainlex status hub add`](commands/status-hub-add.md) | Add status pages to the hub by their addresses. |
| [`stainlex status hub remove`](commands/status-hub-remove.md) | Remove a status page from the hub. |
| [`stainlex status doctor`](commands/status-doctor.md) | Say what is wrong with your page, and what to do. |
| [`stainlex status publish`](commands/status-publish.md) | Publish the page once, also to another store. |
| [`stainlex status preview`](commands/status-preview.md) | Write the whole page to a folder, and publish nothing. |
| [`stainlex status backup`](commands/status-backup.md) | Copy the database to the store of the backups, now. |
| [`stainlex status restore`](commands/status-restore.md) | Put a backup in the place of the database. |
| [`stainlex status import`](commands/status-import.md) | Import a status page from another product. |
| [`stainlex status import statuspage`](commands/status-import-statuspage.md) | Import your page from Atlassian Statuspage. |
| [`stainlex status import instatus`](commands/status-import-instatus.md) | Import your page from Instatus. |
| [`stainlex status subscribers`](commands/status-subscribers.md) | Export or import the subscribers, or delete one. |
| [`stainlex status subscribers export`](commands/status-subscribers-export.md) | Print every subscriber as CSV or JSON. |
| [`stainlex status subscribers import`](commands/status-subscribers-import.md) | Import subscribers from a CSV file. |
| [`stainlex status subscribers delete`](commands/status-subscribers-delete.md) | Delete one subscriber. |
| [`stainlex status export`](commands/status-export.md) | Print everything as JSON, without secrets. |
| [`stainlex status sign-in-link`](commands/status-sign-in-link.md) | Print a link that signs one person in to the admin. |

### Agents

| Command | What it does |
|---|---|
| [`stainlex mcp`](commands/mcp.md) | Serve the stainlex commands to a coding agent as MCP tools over stdio. |
<!-- generated:end -->

## Topics

- [What's new in the next release](whats-new-next.md)
- [What's new in 0.6](whats-new-0.6.md)
- [What's new in 0.5](whats-new-0.5.md)
- [What's new in 0.4](whats-new-0.4.md)
- [Global flags](global-flags.md)
- [Output formats](output-formats.md)
- [Exit codes](exit-codes.md)
- [Environment](environment.md)
- [Troubleshooting](troubleshooting.md)
- [FAQ](faq.md)
- [Commands](commands/index.md)
- [Quickstarts](quickstarts/index.md)
- [Target support](../targets/index.md)

## Later phases

The studio and lsp commands are registered but not built yet. They exit 2 and name the phase that adds them. They have no pages.
