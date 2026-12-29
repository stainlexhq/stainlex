---
title: Guides for AI agents
---

# Guides for AI agents

| Page | What it covers |
|---|---|
| [stainlex monitor](monitor.md) | How an agent creates, runs, debugs and schedules a monitor with the `stainlex` command line alone. |
| [stainlex monitor: history, alert channels and conditions](monitor-history-alerts-conditions.md) | Run history and the dashboard, Slack, email, PagerDuty and signed webhook channels in `config.yml`, failed deliveries, the heartbeat, several locations with a quorum, condition blocks and the Runscope importer's markers. |
| [stainlex monitor: reusing steps and Basic auth](monitor-steps.md) | The `use` step, which runs another check's steps inline (a Runscope subtest), its diagnostics, and `basicAuth` on a request. |
| [stainlex monitor on a serverless runner](monitor-serverless.md) | The commands, limits and diagnostics for running the monitor on AWS Lambda, Cloudflare Workers or GCP Cloud Run. |
| [Run your monitor off your production cloud](monitor-off-production-cloud.md) | Why to run the monitor on a provider other than the one that hosts production, how to choose AWS Lambda, Cloudflare Workers or GCP Cloud Run, the commands for each, costs, and watching the watcher. |
| [stainlex status](status.md) | How an agent sets up a status page, reads it, and writes incidents and planned downtime through its API, and what it leaves to a person. |
| [stainlex mcp](stainlex-mcp.md) | How an agent uses the stainlex commands as MCP tools: what the access flags serve, how to read a result, the order to work in and the limits. |
| [stainlex CLI reference](../cli/index.md) | Every command and flag, one page each, generated from the command line itself and checked by `pnpm harness`. |
