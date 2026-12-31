---
title: Environment
description: "The environment variables stainlex reads, their defaults and the commands they affect."
order: 5
---

# Environment

The CLI reads its environment in one place. An empty value counts as unset, except where noted.

## Paths and toolchains

| Variable | Default | Meaning | Commands |
|---|---|---|---|
| `STAINLEX_CACHE_DIR` | The platform cache directory plus `stainlex`: `%LOCALAPPDATA%` on Windows, `~/Library/Caches` on macOS, `$XDG_CACHE_HOME` or `~/.cache` elsewhere. A relative value is resolved against the working directory. | Where stainlex keeps writable state: check environments, conformance builds, the Deno download and `deno-dir`. | `build`, `monitor setup`, `monitor run`, `monitor bundle`, `conformance`, `postman setup`, `postman generate` |
| `STAINLEX_TOOLCHAIN_NPM`, `_PNPM`, `_YARN`, `_PYTHON`, `_UV`, `_GO`, `_BASH`, `_PYRIGHT` | npm: the npm bundled beside stainlex's Node. The others: the first match on `PATH`. | The executable to use for that toolchain. A set variable wins even when it names nothing, so a typo is reported. On Windows the value needs its extension, such as `python.exe`. | `build`, `diff`, `preview`, `conformance`, for the matching target |
| `STAINLEX_TOOLCHAIN_NODE_MODULES` | Unset. | A `node_modules` directory that holds `typescript`, `jest`, `ts-jest`, `@types/*` and Prism. It is searched before stainlex's own. It is resolved against the working directory. | `build`, `diff`, `preview` |

`conformance` runs its drivers in an isolated environment. They get only `PATH`, `SYSTEMROOT`, `TEMP` and `TMP`, plus what the scenario sets, so a proxy or `NODE_OPTIONS` never reaches a driver.

## Monitor

| Variable | Default | Meaning | Commands |
|---|---|---|---|
| `STAINLEX_DENO_DIR` | `<cache>/deno-dir` | Deno's module cache, seeded by `monitor setup`. | `monitor run`, `monitor daemon`, `monitor serve` with script steps; `monitor bundle` |
| `STAINLEX_DENO_RELEASE_URL` | The pinned release URL. | A mirror to download the Deno zip from. The zip is still checked against its pinned SHA-256. | `monitor setup` |
| `NPM_CONFIG_REGISTRY` | Unset: npm's own registry. | The registry that `deno cache` fetches the script libraries from. | `monitor setup` |
| `STAINLEX_TOOLCHAIN_DENO` | `<cache>/deno/<pinned version>/<platform>/deno`, then `PATH`. | The Deno executable. | `monitor run` with scripts, `monitor bundle` |
| `PORT` | `8080` | The port `monitor serve` listens on when `--port` is absent. A value that is not an integer from 0 to 65535 falls back to 8080. | `monitor serve` |
| `STAINLEX_MONITOR_ENVIRONMENT` | Unset: each check uses its own. | The one named environment `monitor serve` runs every check against. | `monitor serve` |
| `STAINLEX_MONITOR_LOCATION` | Unset: `default`. | The location a run reports (`runId` and `location` in the run report), 1 to 32 lower-case letters, digits or hyphens. `--location` wins. A value outside that pattern exits 2. | `monitor run`, `monitor daemon`, `monitor serve`, the serverless runners |
| `STAINLEX_MONITOR_HISTORY` | Unset: no history is kept. | Where a run keeps its history (a record per run, failure details and a summary per location): a directory, `s3://<bucket>[/<prefix>]` or `gs://<bucket>[/<prefix>]`. `--history` wins. Any other form exits 2. On Lambda only an `s3://` path is accepted. On Workers it is `d1://STAINLEX_MONITOR_DB` for the D1 binding, or unset with the R2 binding `STAINLEX_MONITOR_HISTORY_BUCKET` bound instead. | `monitor run`, `monitor daemon`, `monitor serve`, the serverless runners |
| `RUNSCOPE_ACCESS_TOKEN` | Set by `--token-env`. | The Runscope API token. If it is missing, the command exits 2: `error: No Runscope token was found: set the RUNSCOPE_ACCESS_TOKEN environment variable.` | `monitor import runscope` with `--bucket` |
| `{{env.NAME}}` | n/a | Every variable in the process environment is visible to a check as `{{env.NAME}}`: secrets, and the Slack webhook, which must be exactly one `{{env.NAME}}`. | `monitor run`, `monitor daemon`, `monitor serve` |

### CI variables

`monitor run`, `monitor daemon` and `monitor serve` read these to build the links on the Slack card and in the report. They are unset outside CI.

- GitHub: `GITHUB_ACTIONS`, `GITHUB_SERVER_URL`, `GITHUB_REPOSITORY`, `GITHUB_RUN_ID`, `GITHUB_SHA`, `GITHUB_WORKSPACE`. `GITHUB_WORKSPACE` also sets the root that the Edit links' paths are relative to.
- GitLab: `GITLAB_CI`, `CI_JOB_URL`, `CI_PROJECT_URL`, `CI_COMMIT_SHA`, `CI_PROJECT_DIR`. The repository root is `GITHUB_WORKSPACE`, else `CI_PROJECT_DIR`, else the working directory.
- `HOSTNAME`, `COMPUTERNAME`: the host name, used as the runner label outside CI. This is the daemon's label.

### Read by generated files only

The CLI does not read these.

- `STAINLEX_MONITOR_STATE` and `STAINLEX_MONITOR_REPORTS`: the Cloud Run Dockerfile that `monitor init --target gcp-cloud-run` writes expands them into the flags of `monitor serve`.
- `STAINLEX_MONITOR_BUCKET`, `STAINLEX_MONITOR_DB`, `STAINLEX_MONITOR_REPORT_BUCKET` and `STAINLEX_MONITOR_REPORT_BUCKET_NAME`: read by the generated Lambda and Workers entries.

## Status page

`compose.yml` gives these to the admin from the `.env` beside it. Each store of `status.yml` that begins with `s3://` has four variables of its own. `status init` writes them all into `.env`. [The store's keys](guides/status-page-hosting.md#the-stores-keys) says which key needs what.

| Variable | Default | Meaning | Commands |
|---|---|---|---|
| `STAINLEX_STATUS_S3_ENDPOINT`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY`, `_REGION` | See below. | The store in `publishTo`, or in `--to`. | `status init`, `status serve`, `status publish`, `status preview` |
| `STAINLEX_STATUS_BACKUP_S3_ENDPOINT`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY`, `_REGION` | See below. | The store in `backupTo`. | `status serve`, `status backup` |
| `STAINLEX_MONITOR_S3_ENDPOINT`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY`, `_REGION` | See below. | The store in `monitorHistory`. The monitor reads the same four for its own `s3://` history. | `status serve`, `monitor run`, `monitor daemon`, `monitor serve`, the runner for Lambda |
| `INSTATUS_API_KEY` | None: without it the command exits 2. | An API key of Instatus for the page that you import. To read the subscribers too it needs more than the role Editor. It is held in memory while the page is read, and is never stored. | `status import instatus` |
| `STATUSPAGE_API_KEY` | None: without it the command exits 2. | An API key of Atlassian Statuspage. It opens the whole account there. It is held in memory while the page is read, and is never stored. | `status import statuspage` |
| `{{env.NAME}}` | n/a | A secret that `status.yml` names, such as the client secret of a sign-in provider. If it is not set, only its part is switched off. | `status serve` |

- **Endpoint.** Unset: Amazon S3.
- **Key.** Unset: the standard AWS credentials. Set both halves or neither. The key of the monitor's history counts only with an endpoint.
- **Region.** Unset: `AWS_REGION`. When that is unset too, a store with an endpoint gets `auto`, which suits Cloudflare R2, and a bucket at Amazon is found from `us-east-1`. For a bucket in China or GovCloud, set the region. The monitor itself leaves an unset region to the AWS SDK.

## Postman

| Variable | Default | Meaning | Commands |
|---|---|---|---|
| `STAINLEX_POSTMAN_CONVERTER_DIR` | `<cache>/postman-converter/<pinned version>` | Where `postman setup` installs the pinned Postman converter, and where `postman generate` loads it from. | `postman setup`, `postman generate` |
| `NPM_CONFIG_REGISTRY` | Unset: npm's own registry. | The registry npm installs the converter from. | `postman setup` |
| `POSTMAN_API_KEY` | Set by `--api-key-env`. | The Postman API key, sent only in the `X-API-Key` header and never printed. If it is missing, the command exits 2 with `Postman/ApiKeyMissing` before any request. | `postman push` |
| `POSTMAN_COLLECTION_UID` | Unset. | The collection `postman push` updates when `--collection` is absent. | `postman push` |

## See also

- [Global flags](global-flags.md)
- [`stainlex build`](commands/build.md)
- [`stainlex conformance`](commands/conformance.md)
- [`stainlex status serve`](commands/status-serve.md)
