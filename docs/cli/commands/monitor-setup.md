---
title: stainlex monitor setup
description: "Download the pinned Deno and cache the script libraries, so monitor run works offline."
order: 2
group: Monitor
---

# stainlex monitor setup

<!-- generated:start -->
Download the pinned Deno, check it against its SHA-256, and cache the script libraries. Do this once so that `stainlex monitor run` can run checks that have scripts, offline. Checks without scripts never need it.

**Usage**

```sh
stainlex monitor setup [flags]
```

**Flags**

- `--platform <os-arch>`

  fetch the Deno binary for another platform (win32-x64, linux-x64, darwin-arm64, darwin-x64); the aws-lambda layer needs linux-x64

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `monitor_setup` tool of [`stainlex mcp`](mcp.md), served with `--allow remote --toolsets monitor`.
<!-- generated:end -->

## Rules

- Prints every URL before it fetches it. With `--format json` it prints them to stderr, so stdout stays one JSON document.
- Requires a pinned platform for `--platform`: `win32-x64`, `linux-x64`, `darwin-arm64` or `darwin-x64`. Any other value is a `Monitor/DenoPlatformUnsupported` error.
- Requires `--platform linux-x64` before `monitor bundle` can ship a script check for AWS Lambda. The Lambda layer needs a Linux x86-64 Deno.
- Fetches the other platform's binary first, then sets up this machine's Deno and libraries.
- Running it again does nothing when Deno and the libraries are already in place.
- Reads `STAINLEX_CACHE_DIR` (where the cache lives), `STAINLEX_DENO_RELEASE_URL` (a mirror for the Deno zip, still checked against its SHA-256) and `NPM_CONFIG_REGISTRY` (where the script libraries come from).

## Examples

Set up Deno and the script libraries, then run it again (output from Windows, with `STAINLEX_CACHE_DIR` set to `C:\sxcache`):

```sh
$ stainlex monitor setup
fetching https://github.com/denoland/deno/releases/download/v2.9.8/deno-x86_64-pc-windows-msvc.zip
fetching …
fetching https://registry.npmjs.org/chai
fetching https://registry.npmjs.org/crypto-js
fetching https://registry.npmjs.org/moment
fetching https://registry.npmjs.org/underscore
fetching https://registry.npmjs.org/assertion-error/-/assertion-error-1.1.0.tgz
fetching https://registry.npmjs.org/chai/-/chai-4.3.8.tgz
fetching https://registry.npmjs.org/check-error/-/check-error-1.0.3.tgz
fetching https://registry.npmjs.org/crypto-js/-/crypto-js-4.2.0.tgz
fetching https://registry.npmjs.org/deep-eql/-/deep-eql-4.1.4.tgz
fetching https://registry.npmjs.org/get-func-name/-/get-func-name-2.0.2.tgz
fetching https://registry.npmjs.org/loupe/-/loupe-2.3.7.tgz
fetching https://registry.npmjs.org/moment/-/moment-2.29.4.tgz
fetching https://registry.npmjs.org/pathval/-/pathval-1.1.1.tgz
fetching https://registry.npmjs.org/type-detect/-/type-detect-4.1.0.tgz
fetching https://registry.npmjs.org/underscore/-/underscore-1.13.6.tgz
Deno: C:\sxcache\deno.9.8\win32-x64\deno.exe
Script libraries: C:\sxcache\deno-dir
$ stainlex monitor setup
already set up at C:\sxcache\deno.9.8\win32-x64\deno.exe
```

This output was captured against a loopback mirror of the Deno release and the npm registry, so it runs offline. The loopback host is replaced here by the real GitHub and npm URLs the default run prints. The second `fetching …` line is GitHub's redirect to a signed download URL, printed without its query, and is shortened here.

Download from a mirror that answers 404 (output from Windows):

```sh
$ STAINLEX_DENO_RELEASE_URL=http://127.0.0.1:4599 stainlex monitor setup
fetching http://127.0.0.1:4599/deno-x86_64-pc-windows-msvc.zip
error Monitor/DenoSetupFailed
  GET http://127.0.0.1:4599/deno-x86_64-pc-windows-msvc.zip answered 404.
```

Ask for a platform that is not pinned:

```sh
$ stainlex monitor setup --platform freebsd-x64
error Monitor/DenoPlatformUnsupported
  Deno 2.9.8 is not pinned for freebsd-x64; the pinned platforms are win32-x64, linux-x64, darwin-arm64, darwin-x64.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Deno and the libraries are set up, or already were. |
| 1 | A `Monitor/Deno*` diagnostic: the download failed, the platform is not pinned, or the checksum did not match. |
| 2 | Invalid usage. |
| 3 | An internal fault in stainlex. |

## JSON output

`--format json` prints `{fetchedUrls, denoPath, denoDirectory, isAlreadySetUp, diagnostics}`. There is no published schema.

## See also

- [`monitor run`](monitor-run.md)
- [`monitor bundle`](monitor-bundle.md)
- [API monitoring CLI quickstart](../quickstarts/monitor.md)
- [stainlex monitor, a guide for AI agents](../../agents/monitor.md)
