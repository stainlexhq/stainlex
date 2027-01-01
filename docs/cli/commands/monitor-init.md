---
title: stainlex monitor init
description: "Write the deploy files that run the checks on a schedule, never over a file."
order: 9
group: Monitor
---

# stainlex monitor init

<!-- generated:start -->
Write the files that run your checks on a schedule: a CI workflow, or the files of a serverless runner. Use it once your checks pass locally. It never overwrites a file. It never reads or writes a secret value.

**Usage**

```sh
stainlex monitor init [flags]
```

**Flags**

- `--target <target>`

  what to write the deploy files for (required, here or as --ci <target>, which means the same)

  Choices: github, gitlab, aws-lambda, cloudflare-workers, gcp-cloud-run

- `--dir <dir>`

  the directory of the check files (default: `monitors`)

- `--output <path>`

  the workflow file for a CI target, or the directory the files go under for a serverless one (default: the target's own paths)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `monitor_init` tool of [`stainlex mcp`](mcp.md), served with `--allow write --toolsets monitor`.
<!-- generated:end -->

## Rules

- Requires `--target`: `github`, `gitlab`, `aws-lambda`, `cloudflare-workers` or `gcp-cloud-run`. Without it you get a usage error.
- Requires `--dir` to name an existing directory. It loads the checks to learn their environments and schedules.
- Refuses to overwrite a file: `Monitor/InitTargetExists`. Nothing is written.
- `--output` is the workflow file for a CI target, and the directory the files go under for a serverless target. The default is the target's own paths.
- A CI target warns `Monitor/ScheduleBelowRunnerMinimum` for a check that runs more often than every five minutes.
- A serverless target raises `Monitor/InitParameterIdCollision` when two environment names collide. It refuses names that start with `STAINLEX_MONITOR_DEPLOY_`.
- Writes, per target: `github` the file `.github/workflows/stainlex-monitor.yml`; `gitlab` a GitLab CI job; `aws-lambda` `template.yaml`; `cloudflare-workers` `wrangler.toml` and `monitor-d1-schema.sql`; `gcp-cloud-run` `service.yaml`, `deploy-cloud-run.sh` and `Dockerfile.cloud-run`.
- Secrets appear only as `secrets.NAME` references or comments.
- The generated workflow runs the pinned `@stainlex/cli@<version>` through `npx` and sets `STAINLEX_CACHE_DIR: .stainlex/cache`.

## Examples

Write a GitHub Actions workflow, then run the command again:

```sh
$ stainlex monitor init --target github
Wrote .github/workflows/stainlex-monitor.yml
$ stainlex monitor init --target github
error Monitor/InitTargetExists
  .github/workflows/stainlex-monitor.yml already exists and was not overwritten. Delete it or choose another path with --output.
```

Write the Cloud Run files into `deploy/run`:

```sh
$ stainlex monitor init --target gcp-cloud-run --output deploy/run
Wrote deploy/run/service.yaml
Wrote deploy/run/deploy-cloud-run.sh
Wrote deploy/run/Dockerfile.cloud-run
```

Print the outcome as JSON:

```sh
$ stainlex monitor init --target aws-lambda --format json
{ "plannedPaths": [ "template.yaml" ], "writtenPaths": [ "template.yaml" ], "diagnostics": [], "isFailing": false }
```

Leave out `--target`:

```sh
$ stainlex monitor init
error: required option '--target <target>' not specified
```

It exits 2 and writes nothing. A missing check directory fails the same way as in [`monitor run`](monitor-run.md).

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The files were written. |
| 1 | A `Monitor/*` error: a file exists, or two names collide. |
| 2 | Invalid usage: no `--target`, a bad `--target` value, or a missing check directory. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints the write outcome `{plannedPaths, writtenPaths, diagnostics, isFailing}`. Diagnostics use the same shape as `lint`. There is no published schema.

## See also

- [`monitor bundle`](monitor-bundle.md)
- [`monitor run`](monitor-run.md)
- [API monitoring CLI quickstart](../quickstarts/monitor.md)
- [stainlex monitor on a serverless runner](../../agents/monitor-serverless.md)
- [Run your monitor off your production cloud](../../agents/monitor-off-production-cloud.md)
- Step-by-step deploy guides: [GitHub Actions](../guides/github-actions.md), [GitLab CI](../guides/gitlab-ci.md), [AWS Lambda](../guides/aws-lambda.md), [Cloudflare Workers](../guides/cloudflare-workers.md), [Google Cloud Run](../guides/gcp-cloud-run.md)
