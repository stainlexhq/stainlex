---
title: stainlex monitor bundle
description: "Write a deployable bundle of the checks for a serverless runner, never over a file."
order: 10
group: Monitor
---

# stainlex monitor bundle

<!-- generated:start -->
Write a deployable bundle of your checks for a serverless runner, AWS Lambda or Cloudflare Workers. Use it before you deploy to either. It writes into an absent or empty directory and never over a file. Cloud Run needs no bundle: its image holds the CLI.

**Usage**

```sh
stainlex monitor bundle [flags]
```

**Flags**

- `--target <target>`

  the serverless runner to bundle for (required)

  Choices: aws-lambda, awsLambda, cloudflare-workers, cloudflareWorkers

  Required

- `--dir <dir>`

  the directory of the check files (default: `monitors`)

- `--out <dir>`

  the absent or empty directory to write the bundle to (default: dist/monitor-<target>)

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `monitor_bundle` tool of [`stainlex mcp`](mcp.md), served with `--allow write --toolsets monitor`.
<!-- generated:end -->

## Rules

- Requires `--target`: `aws-lambda` or `cloudflare-workers`. Without it, or with another value, you get a usage error.
- Requires `--dir` to name an existing directory. The default is `monitors`.
- Requires `--out` to be absent or empty. The default is `dist/monitor-<target>`. A non-empty directory is a `Monitor/ImportTargetExists` error.
- Cloudflare Workers refuses checks that have scripts.
- AWS Lambda ships a Deno layer when a check has a script. It refuses unless Deno is a Linux x86-64 executable (`STAINLEX_TOOLCHAIN_DENO`, or the Linux x86-64 one that `stainlex monitor setup` fetched) and a seeded Deno directory exists (`STAINLEX_DENO_DIR`).
- Prints a summary line. When a check has scripts, it adds a note that script fetches are unbounded.

## Examples

Bundle for Cloudflare Workers:

```sh
$ stainlex monitor bundle --dir monitors/generated --target cloudflare-workers
Wrote dist/monitor-cloudflare-workers/bundle-summary.json
Wrote dist/monitor-cloudflare-workers/index.mjs
Wrote dist/monitor-cloudflare-workers/monitor-data.mjs
Bundled 1 check (1 step, 0 scripts, 8 validators) for cloudflare-workers: 1 file, 0.6 MiB unzipped; one run makes at most 6 outbound requests.
```

Bundle for AWS Lambda into another directory:

```sh
$ stainlex monitor bundle --dir monitors/generated --target aws-lambda --out dist/lambda
Wrote dist/lambda/bundle-summary.json
Wrote dist/lambda/function/index.mjs
Wrote dist/lambda/function/monitor-data.mjs
Bundled 1 check (1 step, 0 scripts, 8 validators) for aws-lambda: 1 file, 2.3 MiB unzipped; one run makes at most 6 outbound requests.
```

Bundle again into the same directory:

```sh
$ stainlex monitor bundle --dir monitors/generated --target cloudflare-workers
error Monitor/ImportTargetExists
  dist/monitor-cloudflare-workers is not an empty directory, and monitor bundle writes only into an absent or empty one. Delete it or choose another with --out.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The bundle was written. |
| 1 | A `Monitor/*` error: the directory is not empty, or a refusal such as a script on Cloudflare Workers. |
| 2 | Invalid usage: no `--target`, a bad `--target` value, or a missing check directory. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints the write outcome `{plannedPaths, writtenPaths, diagnostics, isFailing}` and a `summary` object. There is no published schema.

## See also

- [`monitor setup`](monitor-setup.md)
- [`monitor init`](monitor-init.md)
- [`monitor generate`](monitor-generate.md)
- [stainlex monitor on a serverless runner](../../agents/monitor-serverless.md)
- Step-by-step deploy guides: [AWS Lambda](../guides/aws-lambda.md), [Cloudflare Workers](../guides/cloudflare-workers.md)
