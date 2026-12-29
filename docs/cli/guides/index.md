---
title: Guides
description: "Step-by-step guides: run stainlex monitor checks on a schedule on five platforms, keep run history, route alerts and use conditions, keep a Postman collection up to date from GitHub Actions, and release a generated CLI."
order: 1
group: Guides
---

# Guides

## Deploy stainlex monitor

Each guide takes the same example checks from your machine to a schedule on one platform: the files `stainlex monitor init` writes, the deploy, a check that it runs, what a failure looks like, the limits and the tear-down.

| Guide | Runs on | Every | Scripts |
|---|---|---|---|
| [Schedule API tests in GitHub Actions](github-actions.md) | a GitHub Actions cron workflow | 5 minutes at most | yes |
| [GitLab scheduled pipeline for API tests](gitlab-ci.md) | a GitLab pipeline schedule | 5 minutes at most; hourly on GitLab.com Free | yes |
| [API monitoring with EventBridge Scheduler and AWS Lambda](aws-lambda.md) | a Lambda function | 1 minute | yes, in a Deno layer |
| [Cloudflare Workers cron API monitoring](cloudflare-workers.md) | a Worker with a Cron Trigger | 1 minute | no |
| [API monitoring with Cloud Scheduler and Cloud Run](gcp-cloud-run.md) | a private Cloud Run service | 1 minute | yes |

The example checks are in [`monitors/`](monitors/), and the script-free set for Workers in [`monitors-workers/`](monitors-workers/).

## Monitor features

| Guide | What it covers |
|---|---|
| [Keep API monitor run history and write a dashboard](monitor-history-and-dashboard.md) | where the history is kept (a folder, S3, Cloud Storage, R2 or D1), what it holds, and the static dashboard with uptime, latency and failures |
| [Send API monitor alerts to Slack, email, PagerDuty and webhooks](monitor-alert-channels.md) | named channels in `monitors/config.yml`, what each sends, retries, failed deliveries and exit codes |
| [Watch the API monitor itself with a heartbeat](monitor-heartbeat.md) | pairing a ping URL with a service you choose, `url` and `failUrl`, and what counts as the monitor being impaired |
| [Run API monitor checks from several locations and alert once](monitor-locations.md) | one location per runner, one shared history, a quorum of failing locations, claims, and failing open |
| [Skip API monitor steps with conditions](monitor-conditions.md) | condition blocks, what a false one skips, and the markers the Runscope importer leaves |

## Status page

| Guide | What it covers |
|---|---|
| [Sign in to the status page admin with GitHub](status-page-sign-in.md) | the OAuth app, the settings in `status.yml`, who gets in, and what GitHub shows the person |
| [The status page API](status-page-api.md) | every call for components, incidents, planned downtime and drafts, with a command for each, and the limits |

## Postman

| Guide | What it does |
|---|---|
| [Keep a Postman collection up to date from GitHub Actions](postman.md) | generates the collection from your spec and pushes it to Postman when a release is published |

## Release

| Guide | What it does |
|---|---|
| [Release a CLI](release-a-cli.md) | sets up the repositories of a Go SDK and its generated CLI, so each SDK release raises the CLI and each CLI release uploads its programs |

## API docs site

| Guide | What it does |
|---|---|
| [Generate an API docs site](../../guides/docs-site/index.md) | writes a docs site from your spec, with a reference in every SDK language beside your own guides |
| [Host your API docs site](../../guides/docs-site/hosting.md) | puts it online: GitHub Pages, Cloudflare Pages, Netlify, Vercel or a static bucket |
| [Move from a Stainless docs site](../../guides/docs-site/from-stainless-docs.md) | keeps your guides and addresses, and swaps the reference |

For every command and flag, see the [CLI reference](../index.md).
