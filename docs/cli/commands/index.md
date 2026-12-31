---
title: stainlex commands
description: "One page per stainlex command."
order: 1
---

# stainlex commands

<!-- generated:start -->
### Get started

| Command | What it does |
|---|---|
| [`stainlex init`](init.md) | Set stainlex up here: import an existing Stainless, Fern, Speakeasy or Mintlify project, or guess a config from the spec. |
| [`stainlex lint`](lint.md) | Load the config and spec and print diagnostics only. |
| [`stainlex schema`](schema.md) | Print the bundled config JSON schema. |
| [`stainlex spec`](spec.md) | Print the spec after openapi.transforms. |
| [`stainlex explain`](explain.md) | Explain a diagnostic code or a config key. |

### Build and release

| Command | What it does |
|---|---|
| [`stainlex build`](build.md) | Build every enabled target and run its checks. |
| [`stainlex preview`](preview.md) | Show what the working tree changes against a base: diagnostics delta, SDK diff and breaking changes. |
| [`stainlex diff`](diff.md) | Diff the SDK public surface between two revisions of the spec and config. |
| [`stainlex release`](release.md) | Show the release state of this repository. |
| [`stainlex release status`](release-status.md) | Print the next version, the changelog preview and the maturity-ladder position. |
| [`stainlex docs`](docs.md) | Write the docs site, serve it, and write it again on every change. |

### Migrate

| Command | What it does |
|---|---|
| [`stainlex migrate`](migrate.md) | Preview moving an existing Stainless, Fern, Speakeasy or Mintlify project to stainlex.yml, and report how every key and spec extension is handled; --write applies it, the same as init. |
| [`stainlex adopt`](adopt.md) | Adopt a Stainless-generated SDK repository: regenerate its baseline in a scratch clone, classify the drift, commit and verify the adoption, and with --push publish it (F46). |
| [`stainlex workspace`](workspace.md) | Create or show the workspace file. |
| [`stainlex workspace init`](workspace-init.md) | Write .stainlex/workspace.json in the current directory; never overwrites. |
| [`stainlex workspace status`](workspace-status.md) | Print the workspace a run here would use. |

### Test

| Command | What it does |
|---|---|
| [`stainlex conformance`](conformance.md) | Run the conformance scenarios against a target. |

### Monitor

| Command | What it does |
|---|---|
| [`stainlex monitor`](monitor.md) | Run API checks against your SDK and its API. |
| [`stainlex monitor setup`](monitor-setup.md) | Download the pinned Deno and cache the script libraries, so monitor run works offline. |
| [`stainlex monitor import`](monitor-import.md) | Convert Runscope tests to check files, never over a file. |
| [`stainlex monitor import runscope`](monitor-import-runscope.md) | Convert Runscope export files, or a bucket pulled through its API. |
| [`stainlex monitor generate`](monitor-generate.md) | Write starter checks from the SDK model, never over a file. |
| [`stainlex monitor run`](monitor-run.md) | Run the checks once, post to Slack and write the state file. |
| [`stainlex monitor daemon`](monitor-daemon.md) | Run every check when it is due, until interrupted. |
| [`stainlex monitor serve`](monitor-serve.md) | Serve POST /run, which runs the due checks once (Cloud Run). |
| [`stainlex monitor init`](monitor-init.md) | Write the deploy files that run the checks on a schedule, never over a file. |
| [`stainlex monitor bundle`](monitor-bundle.md) | Write a deployable bundle of the checks for a serverless runner, never over a file. |
| [`stainlex monitor explain`](monitor-explain.md) | Explain each failed check of a run report and say what to run next. |
| [`stainlex monitor schema`](monitor-schema.md) | Print the bundled check-file JSON schema. |
| [`stainlex monitor dashboard`](monitor-dashboard.md) | Write a static dashboard site from the run history. |

### Postman

| Command | What it does |
|---|---|
| [`stainlex postman`](postman.md) | Generate a Postman collection from your SDK and push it to Postman. |
| [`stainlex postman setup`](postman-setup.md) | Install the pinned Postman converter into the stainlex cache, so postman generate works offline. |
| [`stainlex postman generate`](postman-generate.md) | Write the Postman collection and its environment files from your SDK and spec, offline. |
| [`stainlex postman push`](postman-push.md) | Upload the collection postman generate wrote into your Postman collection, keeping your team's edits. |

### Status

| Command | What it does |
|---|---|
| [`stainlex status`](status.md) | Run a status page on your own host. |
| [`stainlex status init`](status-init.md) | Set up a status page in this folder, never over a file. |
| [`stainlex status schema`](status-schema.md) | Print the JSON schema of status.yml. |
| [`stainlex status serve`](status-serve.md) | Run the admin and publish the page, until stopped. |
| [`stainlex status incident`](status-incident.md) | Put an incident on the page, update it and resolve it. |
| [`stainlex status incident open`](status-incident-open.md) | Put a new incident on the page. |
| [`stainlex status incident update`](status-incident-update.md) | Add an update to an incident. |
| [`stainlex status incident resolve`](status-incident-resolve.md) | Resolve an incident. |
| [`stainlex status incident list`](status-incident-list.md) | List the incidents that are open or recent. |
| [`stainlex status incident show`](status-incident-show.md) | Show an incident with its updates. |
| [`stainlex status draft`](status-draft.md) | List the drafts of incidents, and publish or dismiss them. |
| [`stainlex status draft list`](status-draft-list.md) | List the drafts that wait for a decision. |
| [`stainlex status draft publish`](status-draft-publish.md) | Publish a draft as an incident. |
| [`stainlex status draft dismiss`](status-draft-dismiss.md) | Dismiss a draft, which readers never see. |
| [`stainlex status downtime`](status-downtime.md) | Plan downtime, move it, start it and end it. |
| [`stainlex status downtime add`](status-downtime-add.md) | Plan downtime. |
| [`stainlex status downtime change`](status-downtime-change.md) | Move a downtime, or make it longer or shorter. |
| [`stainlex status downtime start`](status-downtime-start.md) | Start a planned downtime now. |
| [`stainlex status downtime finish`](status-downtime-finish.md) | Finish a downtime that is running. |
| [`stainlex status downtime cancel`](status-downtime-cancel.md) | Call a downtime off. |
| [`stainlex status component`](status-component.md) | List the components of the page, and set the status of one. |
| [`stainlex status component list`](status-component-list.md) | List the components with what they show. |
| [`stainlex status component set`](status-component-set.md) | Set the status of a component, without an incident. |
| [`stainlex status hub`](status-hub.md) | List other status pages on yours, add them and remove them. |
| [`stainlex status hub list`](status-hub-list.md) | List the status pages of the hub with their states. |
| [`stainlex status hub add`](status-hub-add.md) | Add status pages to the hub by their addresses. |
| [`stainlex status hub remove`](status-hub-remove.md) | Remove a status page from the hub. |
| [`stainlex status doctor`](status-doctor.md) | Say what is wrong with your page, and what to do. |
| [`stainlex status publish`](status-publish.md) | Publish the page once, also to another store. |
| [`stainlex status preview`](status-preview.md) | Write the whole page to a folder, and publish nothing. |
| [`stainlex status backup`](status-backup.md) | Copy the database to the store of the backups, now. |
| [`stainlex status restore`](status-restore.md) | Put a backup in the place of the database. |
| [`stainlex status import`](status-import.md) | Import a status page from another product. |
| [`stainlex status import statuspage`](status-import-statuspage.md) | Import your page from Atlassian Statuspage. |
| [`stainlex status import instatus`](status-import-instatus.md) | Import your page from Instatus. |
| [`stainlex status subscribers`](status-subscribers.md) | Export or import the subscribers, or delete one. |
| [`stainlex status subscribers export`](status-subscribers-export.md) | Print every subscriber as CSV or JSON. |
| [`stainlex status subscribers import`](status-subscribers-import.md) | Import subscribers from a CSV file. |
| [`stainlex status subscribers delete`](status-subscribers-delete.md) | Delete one subscriber. |
| [`stainlex status export`](status-export.md) | Print everything as JSON, without secrets. |
| [`stainlex status sign-in-link`](status-sign-in-link.md) | Print a link that signs one person in to the admin. |

### Agents

| Command | What it does |
|---|---|
| [`stainlex mcp`](mcp.md) | Serve the stainlex commands to a coding agent as MCP tools over stdio. |
<!-- generated:end -->


