---
title: CLI generation, Speakeasy
sources:
  - https://www.speakeasy.com/docs/cli-generation
  - https://www.speakeasy.com/docs/cli-generation/create-cli
  - https://www.speakeasy.com/docs/cli-generation/customize-cli
  - https://www.speakeasy.com/docs/cli-generation/distribute-cli
  - https://www.speakeasy.com/blog/release-cli-generation
  - https://github.com/speakeasy-api/openapi-generation
  - https://github.com/speakeasy-api/speakeasy
retrieved: 2026-12-24
---

# CLI generation, Speakeasy

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records how Speakeasy generates a **CLI for an API owner's
users** from an OpenAPI document. It is the closest like-for-like competitor to Stainless's CLI target.
Research per principles [P11 and P12](../01-principles/principles.md). Compared in
[the matrix](cli-comparison.md).

All URLs retrieved 2026-12-24. Paraphrased, not quoted.

## What it generates

- A **Go** command-line program on **Cobra**, wrapping a generated Go SDK
  (https://www.speakeasy.com/docs/cli-generation/create-cli).
- Maturity: announced 2026-03-23 as beta, access by request
  (https://www.speakeasy.com/blog/release-cli-generation). One docs page still said alpha in a search
  snippet. Treat as beta. Whether access is still gated at 2026-12-24 is UNCONFIRMED.
- Inputs: OpenAPI 3.0, 3.1 or JSON Schema.
- Output project: binary entry point, docs generator, internal packages (commands, SDK client, config and
  keychain, flag building, output formatting, usage help, explorer, the SDK), `install.sh`,
  `install.ps1`, a GoReleaser config, `go.mod`, a README.

## Setup and teardown (least brain work)

1. Install the Speakeasy CLI: `brew install speakeasy-api/tap/speakeasy`.
2. Run `speakeasy quickstart --target cli`. Three prompts: `packageName` (Go module path), `cliName`
   (binary and config directory name, default `cli`), `envVarPrefix` (default `CLI`).
3. Or non-interactive: `speakeasy run cli --schema openapi.yaml --out ./dir`.
4. `go build`, then run `configure`.

Concepts needed: Speakeasy account and CLI login (UNCONFIRMED whether anonymous local use works), the three
names above, the OpenAPI spec, and the `.speakeasy/gen.yaml` file. The first run writes `gen.yaml`.
Beta access is an extra step. Roughly 4 concepts and 3 answers before the first binary.

## Config keys (`gen.yaml`, `cli:` section)

From https://www.speakeasy.com/docs/cli-generation/customize-cli:

| Key | Default | Meaning |
|---|---|---|
| `cliName` | `cli` | Binary name; also feeds config dir, completions, docs |
| `removeStutter` | `true` | Drops repeated tag words from command names |
| `envVarPrefix` | `CLI` | Prefix for credential, server URL and timeout env vars |
| `interactiveTheme` | — | Hex colours for five roles (accent, dim, subtle, error, success) |
| `enableCustomCodeRegions` | `false` | Keeps hand-written code in marked regions across regeneration |
| `generateRelease` | `true` | Emits GoReleaser config, GitHub release workflow, install scripts |

Distribution options (Homebrew tap, WinGet, nFPM) are also switches in `gen.yaml`; their exact key names
are UNCONFIRMED here.

## Command design

- One command per operation, grouped by tag; `list-users` under tag `users` becomes `users list`.
- Input precedence: flags, then `--body` JSON, then stdin JSON.
- Byte fields accept a file path, base64 (standard or URL-safe) or a raw string.
- Pagination: `--all` and `--max-pages`. Streaming (SSE, JSONL) is emitted incrementally.
- Runtime flags: `--timeout`, `--header`, `--no-retries`, `--retry-max-elapsed-time` (only when the API
  has retries enabled), `--include-headers`, `--dry-run`, `--debug` (both redact common secrets).
- Binary responses: `--output-file` or `--output-b64`; raw binary refuses to print to a terminal.
- `--usage` prints a KDL description of a command (flags, defaults, aliases, config metadata).
- Interactive mode (on by default in the generator): prompts for missing required fields, an `explore`
  browser, interactive `configure` and `auth login`. Only when stdin and stdout are terminals;
  `--no-interactive` turns it off.
- **Agent mode**: `--agent-mode`, or detected from known AI coding tools. Defaults output to TOON,
  structured error codes, no prompts, no explorer auto-launch. The blog adds `llms.txt`, a `skills.md`
  and JSON Schemas for commands and responses.
- Completions: bash, zsh, fish, PowerShell.

## Auth

OAuth 2.0, API keys, bearer tokens and custom schemes (blog). Precedence for security credentials: flag,
environment variable, OS keychain, config file. Global parameters skip the keychain: flag, env, config.
`configure` stores secrets in the keychain when one exists, other values in `config.yaml`. With interactive
auth on and global security present, an `auth` group gives `login`, `whoami`, `logout`.

## Output formats

`pretty` (human default), `json`, `yaml`, `table`, `toon`; `--jq` filters and emits JSON. Compare with
Stainless: no `jsonl` or `raw` in the list seen, but a table view and the agent-oriented TOON are added.

## Distribution

GoReleaser on a version tag builds Linux, macOS and Windows for amd64 and arm64, publishes archives and
checksums to GitHub Releases. Options: Homebrew tap (token `HOMEBREW_TAP_GITHUB_TOKEN`), WinGet
(`WINGET_GITHUB_TOKEN`, fork of `microsoft/winget-pkgs`), nFPM packages. The workflow GPG-signs the
checksum file using `CLI_GPG_SECRET_KEY` and `CLI_GPG_PASSPHRASE` (always required). Install scripts try
`/usr/local/bin` then `~/.local/bin` on Unix. `go install` works but shows version `(devel)`. npm is not
described (https://www.speakeasy.com/docs/cli-generation/distribute-cli).

## Licence, pricing and lock-in

- The generator was open-sourced on 2026-09-17 under AGPL-3.0 (search report, UNCONFIRMED against a
  first-party post); the repo lists CLI applications among outputs
  (https://github.com/speakeasy-api/openapi-generation). The `speakeasy` command-line repo reports no SPDX
  licence (`NOASSERTION`).
- **Generated output licence is a choice the user must make**: AGPL-3.0-only, or a commercial licence
  backed by a token. The generator refuses to run until it is chosen. Commercial tokens last 30 days and
  are refreshed by rerunning `./zero`; the page says rights continue after expiry. This is the sharpest
  lock-in finding: output is not licence-free by default.
- Pricing: public SDK prices are gone from the official page (September 2026 view: one Enterprise tier);
  third-party sites quote about 250 and 600 USD a month per target and a free tier of one target. All of
  these are UNCONFIRMED. CLI-specific pricing is UNCONFIRMED.

## Limits

- Go only. Beta, access by request.
- Depends on the generated Go SDK, so a Speakeasy SDK target underlies it.
- Custom code survives regeneration only inside enabled regions.
- No npm, no man pages mentioned on the pages read.

## Migrating away

A user leaves by taking the generated Go repo (licence caveat above). To keep generating they would need:
tag-grouped command naming with stutter removal, `--body`/stdin precedence, keychain-first credentials,
`--agent-mode` and TOON output, the `gen.yaml` `cli:` keys, and the install scripts. None of that maps from a
`stainless.yml`, so a Stainless-to-Speakeasy move is a rebuild of config, not an import.
