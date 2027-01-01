---
title: "CLI troubleshooting: common errors and fixes"
description: "CLI troubleshooting for stainlex: fix common errors, read exit codes such as exit code 2, and solve install, Deno download, spec and monitor run failures."
order: 6
group: Reference
---

# CLI troubleshooting: common errors and fixes

This CLI troubleshooting page lists the most common stainlex errors and how to fix them. Each entry starts with the exact message, or a short symptom when there is none. Run with `--debug` to get more detail. Each diagnostic code, such as `Monitor/DenoSetupFailed`, has its own page in the [diagnostics index](https://stainlex.dev/diagnostics).

## Install and setup

### `npm warn EBADENGINE` or a syntax error on start

**Cause:** Your Node is older than the `engines` field of `@stainlex/cli`, which is `>=24.18`.

**Fix:**

```sh
node --version
```

Install Node 24.18 or later, then run stainlex again. See [Install](index.md#install).

### `npx` runs an old version

**Cause:** `npx` reuses a copy it cached earlier.

**Fix:** Name the version, or ask for the latest.

```sh
npx @stainlex/cli@latest --version
```

In CI, pin the version instead. See the [FAQ](faq.md#how-do-i-pin-a-version-in-ci).

### The cache is in the wrong place, or you want to clear it

**Cause:** stainlex keeps the Deno download, the script libraries and conformance builds in one cache directory. It is `%LOCALAPPDATA%\stainlex` on Windows, `~/Library/Caches/stainlex` on macOS, and `$XDG_CACHE_HOME/stainlex` or `~/.cache/stainlex` elsewhere.

**Fix:** Move it with `STAINLEX_CACHE_DIR`. To clear it, delete the `stainlex` folder only, never the parent cache directory. Run `monitor setup` again afterwards.

```sh
STAINLEX_CACHE_DIR=/var/cache/stainlex stainlex monitor setup
```

See [Environment](environment.md).

### A toolchain variable does nothing on Windows

**Cause:** On Windows, the value of `STAINLEX_TOOLCHAIN_PYTHON` and its siblings needs its extension. A set variable that names nothing is reported, not ignored.

**Fix:**

```powershell
$env:STAINLEX_TOOLCHAIN_PYTHON = "C:\Python312\python.exe"
```

See [Environment](environment.md#paths-and-toolchains).

## Config and spec

### `error: No config file at ./. Run stainlex init to write a stainlex.yml, or name a config with --config.`

**Cause:** There is no `stainlex.yml` in the working directory, or the file `--config` names is not there. `lint` also prints `0 diagnostic(s); the run failed.` before this line.

**Fix:** Run from the project directory, name the file, or write a first config.

```sh
stainlex --config path/to/stainlex.yml lint
stainlex init --spec openapi.yml
```

See [`stainlex lint`](commands/lint.md), [`stainlex init`](commands/init.md) and [Global flags](global-flags.md).

### `error: stainless.yml is now stainlex.yml. Pass --config stainlex.yml`

**Cause:** The project has moved, and a command, a CI step or `.stainlex/workspace.json` still names the old file.

**Fix:** Use the name the message gives. In the GitHub Action that is `config_path`.

```sh
stainlex --config stainlex.yml lint
```

### `fatal Migration/NotMigrated`: this project has Stainless files and no `stainlex.yml`

**Cause:** From 0.4.0, stainlex reads only `stainlex.yml`. The directory has a `stainless.yml`, a `*.stainless.yml` or a Stainless workspace file that was never moved.

**Fix:** Commit your changes, then run this once in the project's root. It renames the files, and prints the commands that undo it.

```sh
stainlex init
```

When the message names a config in another folder, run the command it gives, for example `stainlex init --config api/stainless.yml`. To keep building until then, name the old file: `stainlex --config stainless.yml build`, or `config_path: stainless.yml` in the GitHub Action. See [Upgrade to stainlex 0.4](upgrade-to-0.4.md).

### `error Migration/LeftoverStainlessFile`: a Stainless file is still beside `stainlex.yml`

**Cause:** `stainlex.yml` is the config, so the Stainless file is ignored. A change someone makes there has no effect.

**Fix:** Move any change you still need into `stainlex.yml`, then remove the old file with `git rm stainless.yml`.

### `error: init writes a config and does not read one, so --config can only name the Stainless config to import; name the spec with --spec.`

**Cause:** `init` writes `stainlex.yml`. The only config it takes is a Stainless one to import.

**Fix:**

```sh
stainlex init --spec openapi.yml
```

See [`stainlex init`](commands/init.md).

## Build and SDKs

### `error: --push, --resume and --config-branch need --integrate.`

**Cause:** Those three flags act on the integrated branch. Without `--integrate` there is no branch to act on.

**Fix:**

```sh
stainlex build --integrate --push
```

See [`stainlex build`](commands/build.md).

### `error: --config-branch builds locally; it takes neither --push nor --resume.`

**Cause:** A config-branch build never publishes.

**Fix:** Drop `--push` and `--resume`.

```sh
stainlex build --integrate --config-branch my-change
```

See [`stainlex build`](commands/build.md).

### `note Build/TestsSkipped [typescript]`

**Cause:** You passed `--skip-tests`. This is a note, so the exit code is still 0. The type-check still runs.

**Fix:** Run without the flag when you want the SDK's tests to run.

```sh
stainlex build
```

See [`stainlex build`](commands/build.md).

## Migrate and adopt

### `error: adopt needs --frozen-at <time>, an ISO 8601 time such as 2026-11-13T09:00:00Z.`

**Cause:** A fresh adoption needs the time Stainless last generated the SDK. A missing or unparsable value is refused.

**Fix:**

```sh
stainlex adopt sdk --frozen-at 2026-11-13T09:00:00Z
```

See [`stainlex adopt`](commands/adopt.md) and [Migrate from Stainless](quickstarts/migrate-from-stainless.md).

### `error: adopt --push needs --bot-identity, the adoption commit's author.`

**Cause:** `--push` publishes the adoption commit, so it needs an author.

**Fix:**

```sh
stainlex adopt sdk --frozen-at 2026-11-13T09:00:00Z --push --bot-identity "Name <name@example.com>"
```

See [`stainlex adopt`](commands/adopt.md).

## Monitor and Deno

### `error: No checks directory at nothere. Create it, or name another with --dir.`

**Cause:** `monitor run`, `daemon`, `init` and `bundle` read check files from `--dir`, and it does not exist. This is a usage error, exit 2.

**Fix:** Create the directory, or point at the right one.

```sh
stainlex monitor run --dir monitors
```

See [`stainlex monitor run`](commands/monitor-run.md).

### `error: required option '--target <target>' not specified`

**Cause:** `monitor init` needs to know what to write the deploy files for. `monitor bundle` and `conformance` need `--target` too.

**Fix:** Name a target: `github`, `gitlab`, `aws-lambda`, `cloudflare-workers` or `gcp-cloud-run`.

```sh
stainlex monitor init --target github
```

See [`stainlex monitor init`](commands/monitor-init.md).

### `error: Name the Runscope export files to read, or a bucket to pull with --bucket <key>.`

**Cause:** `monitor import runscope` was given neither export files nor `--bucket`. Nothing is written.

**Fix:**

```sh
stainlex monitor import runscope exports/bucket.json
```

See [`stainlex monitor import runscope`](commands/monitor-import-runscope.md).

### `No Runscope token was found: set the RUNSCOPE_ACCESS_TOKEN environment variable.`

**Cause:** `Monitor/RunscopeTokenMissing`. `--bucket` pulls the tests through the Runscope API, which needs a token.

**Fix:**

```sh
RUNSCOPE_ACCESS_TOKEN=... stainlex monitor import runscope --bucket <key>
```

See [Environment](environment.md#monitor) and [Migrate from Runscope](quickstarts/migrate-from-runscope.md).

### `Check "health" uses {{env.NAME}}, which is not set or empty; the check is skipped.`

**Cause:** The check uses a variable that is not in the process environment, or is there and empty. GitHub Actions passes a secret that the repository does not have as an empty text. The diagnostic is `Monitor/EnvironmentVariableMissing`. The check is skipped, and the run exits 1.

**Fix:** Set the variable the message names, then run again.

```sh
CARDS_TOKEN=... stainlex monitor run
```

Diagnostic: [`Monitor/EnvironmentVariableMissing`](https://stainlex.dev/diagnostics/Monitor/EnvironmentVariableMissing). Command: [`stainlex monitor run`](commands/monitor-run.md).

### A script step fails with `Deno's cache lacks the script libraries; run `stainlex monitor setup``

**Cause:** Checks with scripts run in Deno. The Deno download and the script libraries are not cached yet. Checks without scripts never need this. If the message is `Deno did not start: ...`, the executable is missing or blocked.

**Fix:** Run setup once, with a network.

```sh
stainlex monitor setup
```

See [`stainlex monitor setup`](commands/monitor-setup.md).

### `Deno 2.9.8 is not pinned for freebsd-x64; the pinned platforms are win32-x64, linux-x64, darwin-arm64, darwin-x64.`

**Cause:** `Monitor/DenoPlatformUnsupported`. There is no pinned Deno build for this operating system and architecture. Only checks with scripts are affected.

**Fix:** Run the checks that have scripts on a pinned platform: in CI, on another machine, or in the container `ghcr.io/stainlexhq/stainlex-monitor` (linux-x64, with Deno inside), which Docker runs under emulation on another processor. Checks without scripts need no setup and run as they are. `--platform linux-x64` does not help here: after the other platform's binary it sets this machine up too, which fails in the same way.

Diagnostic: [`Monitor/DenoPlatformUnsupported`](https://stainlex.dev/diagnostics/Monitor/DenoPlatformUnsupported).

### `The Deno archive from <url> has SHA-256 <actual>, not the pinned <pinned>. Nothing was written.`

**Cause:** `Monitor/DenoDownloadMismatch`. The archive you got is not the one stainlex pins. A proxy, a bad mirror or a damaged download is the usual reason. stainlex refuses it and writes nothing.

**Fix:** Run setup again. If you set `STAINLEX_DENO_RELEASE_URL`, check that the mirror serves the unchanged release. If it repeats on the default URL, report a bug.

```sh
stainlex monitor setup
```

Diagnostic: [`Monitor/DenoDownloadMismatch`](https://stainlex.dev/diagnostics/Monitor/DenoDownloadMismatch).

### `deno cache refused the pinned lock: ...`

**Cause:** `Monitor/DenoLibraryMismatch`. A script library failed its checksum, or the lock does not match what the registry served. This often means an npm mirror that rewrites packages.

**Fix:** Point setup at the real registry, or at a mirror that serves the packages unchanged.

```sh
NPM_CONFIG_REGISTRY=https://registry.npmjs.org/ stainlex monitor setup
```

Diagnostic: [`Monitor/DenoLibraryMismatch`](https://stainlex.dev/diagnostics/Monitor/DenoLibraryMismatch).

### `<path> exists and is not a directory stainlex set up (no .seed-key); it was left as it is. Move it away, or choose another directory.`

**Cause:** `Monitor/DenoSetupFailed`. Setup found a directory it did not create, so it will not replace it. This happens when `STAINLEX_CACHE_DIR` or `STAINLEX_DENO_DIR` points at a folder that holds other files.

**Fix:** Move that folder, or give setup an empty one.

```sh
STAINLEX_CACHE_DIR=/var/cache/stainlex stainlex monitor setup
```

Diagnostic: [`Monitor/DenoSetupFailed`](https://stainlex.dev/diagnostics/Monitor/DenoSetupFailed).

### `GET <url> answered 404.` or `GET <url> failed: <reason>.`

**Cause:** `Monitor/DenoSetupFailed`. The download failed: a bad mirror URL, a firewall, or no network. `monitor setup` prints each URL before it fetches it, so you can see which one.

**Fix:** In a network that blocks the default hosts, use mirrors. `STAINLEX_DENO_RELEASE_URL` replaces the Deno download. `NPM_CONFIG_REGISTRY` replaces the registry for the script libraries.

```sh
STAINLEX_DENO_RELEASE_URL=https://mirror.example.com/deno \
NPM_CONFIG_REGISTRY=https://npm.example.com/ \
stainlex monitor setup
```

The Deno zip is still checked against its pinned SHA-256. Diagnostic: [`Monitor/DenoSetupFailed`](https://stainlex.dev/diagnostics/Monitor/DenoSetupFailed).

### You are offline

**Cause:** Only `monitor setup` uses the network. Everything else runs offline.

**Fix:** Run `monitor setup` once on a machine with a network, then copy the cache directory (see above) to the offline machine, or set `STAINLEX_CACHE_DIR` to a shared path. Checks without scripts need no setup at all.

See [`stainlex monitor setup`](commands/monitor-setup.md).

## CI

### `error: --format junit is for monitor run only.`

**Cause:** Only `monitor run` prints JUnit XML.

**Fix:**

```sh
stainlex monitor run --format junit
```

See [Output formats](output-formats.md).

### A CI step fails on a note you do not care about

**Cause:** The step uses `--fail-on note`, or a `warning` threshold lower than you want. The default is `error`.

**Fix:** Raise the threshold, or ignore diagnostics.

```sh
stainlex lint --fail-on error
```

See [Global flags](global-flags.md) and [Exit codes](exit-codes.md).

### `monitor setup` runs on every CI job

**Cause:** The cache is new on each job, so setup downloads again.

**Fix:** Cache the stainlex cache directory between jobs, or set `STAINLEX_CACHE_DIR` to a path your CI caches. Setup says `already set up at <path>` and exits 0 when it finds a good cache.

See [Environment](environment.md).

## Output formats

### `error: --format jsonl is for lint --watch, preview --watch and monitor daemon only.`

**Cause:** `jsonl` prints one document per run, so only commands that run repeatedly accept it.

**Fix:** Use `--format json` for one document.

```sh
stainlex build --format json
```

See [Output formats](output-formats.md).

### `error: lint --watch cannot print --format json, one document for several runs; use --format jsonl.`

**Cause:** A watch run has several results, and `json` is one document. `preview --watch` says the same.

**Fix:**

```sh
stainlex lint --watch --format jsonl
```

See [`stainlex lint`](commands/lint.md).

## Exit codes: what exit code 2, 1 and 3 mean

| Code | Meaning | What to do |
|---|---|---|
| 1 | A diagnostic at or above `--fail-on`, or a failed build, lint, test or check step. | Read the diagnostics. Fix the spec, the config or the check. |
| 2 | Invalid usage: an unknown flag, a bad value, or missing input such as a file or directory. | Read the `error:` line. Fix the command. |
| 3 | An internal fault in stainlex. | Report a bug. Run again with `--debug` and attach the stack trace. |

Open an issue at <https://github.com/stainlexhq/stainlex/issues>. See [Exit codes](exit-codes.md).

### Piping into `head` stops the output but the exit code is not 0

**Cause:** When the reader closes early, stainlex ignores the closed pipe and keeps the exit code the run decides. A failing `lint | head` still exits 1.

**Fix:** None needed. Read the exit code of `stainlex`, not of `head`. In bash, use `${PIPESTATUS[0]}`.
