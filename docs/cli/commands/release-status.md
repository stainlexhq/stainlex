---
title: stainlex release status
description: "Print the next version, the changelog preview and the maturity-ladder position."
order: 5
group: Build and release
---

# stainlex release status

<!-- generated:start -->
Prints the next version, a changelog preview and the maturity-ladder position of the repository you run it in. It works offline. Use it before you cut a release.

**Usage**

```sh
stainlex release status [flags]
```

**Global flags**

Every command also takes the [global flags](../global-flags.md): `--spec`, `--allow-remote-refs`, `--config`, `--format`, `--fail-on`, `--verbose`, `--debug`, `--help`.

**Agent access:** the `release_status` tool of [`stainlex mcp`](mcp.md), served by default.
<!-- generated:end -->

## Rules

- Reads `release-please-config.json`. It must hold `$schema` as a string and `extra-files` as an array. If the file is missing or wrong, the command exits 2.
- Needs `.release-please-manifest.json`, a tag `v<manifest version>` and an `origin` remote with an address. It never fetches.
- In a partial clone (`git clone --filter`), needing a file that was never downloaded exits 1 and names the command that completes the clone.
- It runs no program the repository's git config names: no hook, fsmonitor, external diff or textconv, nor a content filter such as Git LFS.
- Breaking-change detection needs exactly one target whose `production_repo` names the `owner/repo` of `origin`. Otherwise it raises the warning `Breaking/DetectionNotRun` and does not bump the version for breaks.
- Under `--format pretty`, the report goes to stdout and the diagnostics go to stderr. Under `--format json`, one document goes to stdout.

## Examples

**Show the release state**

```sh
$ stainlex release status
```

```text
Current version: 0.1.0-alpha.1
Next version: 0.1.0-alpha.2
Maturity: 0.x (0 error(s), 0 warning(s), 1 note(s))

Changelog preview:
## 0.1.0-alpha.2 (2026-12-14)

Full Changelog: [v0.1.0-alpha.1...v0.1.0-alpha.2](https://github.com/acme/sdk/compare/v0.1.0-alpha.1...v0.1.0-alpha.2)

### Features

* **accounts:** add open ([56aa656](https://github.com/acme/sdk/commit/56aa6562ad0f7820827b89873fdac3f45bcb6489))

### Bug Fixes

* stop retrying a 4xx ([d6f6057](https://github.com/acme/sdk/commit/d6f6057b9c2cddefb414f485d1fb579a4eb219f5))
…
```

**Run it where there is no release file**

```sh
$ stainlex release status
```

```text
error: Cannot read 'release-please-config.json': the file does not exist.
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | The report was printed and nothing is at or above `--fail-on`. |
| 1 | A diagnostic at or above `--fail-on`. With `--fail-on note` the example above exits 1. |
| 2 | A missing release file, tag or `origin` address. |
| 3 | Internal error. |

## JSON output

`--format json` prints `schemaVersion`, `isFailing`, `currentVersion`, `nextVersion`, `changelogPreview`, `maturity` and `diagnostics`. Print the schema with [`stainlex schema --result`](schema.md).

## See also

- [`stainlex release`](release.md)
- [`stainlex diff`](diff.md)
- [`stainlex build`](build.md)
- [Exit codes](../exit-codes.md)
