---
title: API monitoring CLI quickstart
description: "API monitoring CLI quickstart: write checks, run them from the command line with the stainlex CLI, post failures to Slack and schedule the run."
order: 3
group: Quickstarts
---

# API monitoring CLI quickstart

This API monitoring CLI quickstart takes about five minutes. You write checks for your API, run them, and schedule them in CI. You need Node 24 or later. Run each command with
`npx @stainlex/cli`, or install it with `npm i -g @stainlex/cli` and run `stainlex`.

## 1. Set up the script runtime

```sh
$ npx @stainlex/cli monitor setup
fetching https://github.com/denoland/deno/releases/download/v2.9.8/deno-x86_64-pc-windows-msvc.zip
fetching …
fetching https://registry.npmjs.org/chai
…
Deno: C:\sxcache\deno.9.8\win32-x64\deno.exe
Script libraries: C:\sxcache\deno-dir
```

This is real output from Windows, captured against a loopback mirror and shortened. The loopback host is replaced by the real GitHub and npm URLs. See [`monitor setup`](../commands/monitor-setup.md) for the whole list.

This downloads the pinned Deno and caches the script libraries. Checks with scripts need it. Skip it if yours have none.

## 2. Write the checks

If you have an OpenAPI spec and a `stainlex.yml`, generate starter checks from them:

```sh
$ npx @stainlex/cli monitor generate
Wrote monitors/generated/cards.monitor.yml
warning Monitor/GenerateMethodSkipped
  cards.retrieve was left out: card_id has no example, and no list whose items have an id gives one to take it from.
warning Monitor/GenerateMethodSkipped
  accounts.cards.list was left out: it needs a path parameter.
```

It wrote one check file and left out two methods it cannot call. It never overwrites a file.

Or write a check by hand in `monitors/health.monitor.yml`:

```yaml
name: health
steps:
  - request:
      method: GET
      url: "{{env.API_BASE_URL}}/health"
    assert:
      - source: status
        is: equals
        value: 200
```

## 3. Run the API monitoring checks

A generated check reads the API's base URL from the environment named on the command line, and its token from
`CARDS_TOKEN`. Name the environment in `monitors/generated/environments.yml`:

```yaml
environments:
  production:
    baseUrl: https://api.example.com
```

Then run the checks:

```sh
$ CARDS_TOKEN=my-token npx @stainlex/cli monitor run --dir monitors/generated --environment production
PASS cards (21 ms)
1 of 1 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed
```

This output is real. It ran the generated `cards` check against a local server that answers `GET /cards` with an
empty list, so `baseUrl` there was a loopback address. A failing check exits 1. Without `CARDS_TOKEN` the check fails
with `unresolvedVariable: no value for env.CARDS_TOKEN`. Each run also writes the HTML report
`.stainlex/monitor-report.html`. Open it in a browser to see every step.

## 4. Run them on a schedule

```sh
$ npx @stainlex/cli monitor init --target github
Wrote .github/workflows/stainlex-monitor.yml
```

This wrote a GitHub Actions workflow that runs the checks on a cron schedule. Commit it. Use `--target gitlab` for
GitLab CI.

To get alerts in Slack, add a webhook route to a check and store the URL as a CI secret:

```yaml
slack:
  webhook: "{{env.SLACK_WEBHOOK_URL}}"
```

Stainlex posts one message per run, with a card per check. Failed checks come first.

**Or run them in a container.** The image runs `stainlex monitor daemon` and has Deno inside. It is linux/amd64 only:

```sh
docker pull ghcr.io/stainlexhq/stainlex-monitor:latest
docker run -d --env-file .env -v "$PWD/monitors:/work/monitors:ro" -v monitor-state:/state ghcr.io/stainlexhq/stainlex-monitor:latest
```

The `.env` file holds the Slack webhook URL and the tokens your checks name. Never commit it.
[`docker/monitor/compose.example.yml`](../../../docker/monitor/compose.example.yml) is the same run as a Compose file. Check
the [signature of the image](../../../README.md#verify-a-release) first.

## Next steps

- [`monitor run`](../commands/monitor-run.md): every option, the exit codes and the JSON report.
- [`monitor generate`](../commands/monitor-generate.md) and [`monitor init`](../commands/monitor-init.md).
- [`monitor explain`](../commands/monitor-explain.md): what failed, and the command to run next.
- [`monitor init`](../commands/monitor-init.md) also writes AWS Lambda, Cloudflare Workers and Cloud Run files.
- Deploy step by step: [GitHub Actions](../guides/github-actions.md), [GitLab CI](../guides/gitlab-ci.md), [AWS Lambda](../guides/aws-lambda.md), [Cloudflare Workers](../guides/cloudflare-workers.md) or [Google Cloud Run](../guides/gcp-cloud-run.md).
- [Write steps and assertions](../../agents/monitor.md)
