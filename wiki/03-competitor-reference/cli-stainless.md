---
title: CLI generation, Stainless
sources:
  - https://github.com/anthropics/anthropic-cli
  - https://github.com/openai/openai-cli
  - https://github.com/Increase/increase-cli
  - https://github.com/stainless-api/stainless-api-cli
  - https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
  - https://platform.claude.com/docs/en/cli-sdks-libraries/cli/using
  - https://platform.claude.com/docs/en/cli-sdks-libraries/cli/scripting
  - https://www.stainless.com/docs/targets/cli/
retrieved: 2026-12-24
---

# CLI generation, Stainless

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page covers how Stainless generates the **CLI an API owner ships
to its users** (`targets.cli`), seen through real generated repositories. It does not repeat the config
reference. For the keys, the diagnostics and the secrets list, read
[the CLI target page](../03-stainless-reference/targets/cli.md) first; this page adds only what is new or
changed since its 2026-10-28 retrieval. Competitor research per principles
[P11 and P12](../01-principles/principles.md). Owning stainlex feature: [F30](../02-spec/f30-cli-target.md).

All URLs were retrieved on 2026-12-24.

## What is new since the existing wiki page

| Finding | Evidence |
|---|---|
| Stainless's own docs URL for the CLI target (`/docs/targets/cli/`) now answers 301 to the Anthropic acquisition announcement. The docs are no longer a live source. The wiki's earlier `/docs/cli/` capture and the real repos are the evidence. | https://www.stainless.com/docs/targets/cli/ (redirect observed 2026-12-24) |
| The flagship generated CLIs are now first-party vendor products: Anthropic's `ant`, OpenAI's `openai`, and Increase's `increase`. All three are Go, Apache-2.0. | repos listed below |
| The CLI framework is `urfave/cli` (build tag `urfave_cli_no_template` in the goreleaser files). Tools use `@completion` and `@manpages` meta-commands (the `@` prefix keeps them out of the API command namespace). | `.goreleaser.yml` of the repos below |
| Flags take relaxed YAML or JSON for structured values (unquoted keys), repeatable flags build arrays, and a stdin document is merged with flags (flags win). | https://platform.claude.com/docs/en/cli-sdks-libraries/cli/using |
| `--transform` runs per list item, not on the pagination envelope, unless `--format raw`. `-r`/`--raw-output` strips JSON quotes, like `jq -r`. | same |
| Default format depends on the method kind: create and update default to `auto` (indented JSON); list and retrieve open the explorer on a terminal and print JSON when piped. | same |
| The explorer is a fold-and-search TUI (arrows, `/` search, `q`). Non-terminal output falls back to JSON with a warning. | same; `pkg/cmd/cmdutil.go` in anthropic-cli |
| Long output streams to a pager only when it will not fit the terminal window. | `feedPager` in `pkg/cmd/cmdutil.go`, anthropic-cli |
| Error output: method, URL, status, then body, all on stderr, exit code 1. `--format-error` and `--transform-error` shape it. | https://platform.claude.com/docs/en/cli-sdks-libraries/cli/scripting |
| Secrets without env vars: `--api-key-stdin` and `--auth-token-stdin` read the credential from stdin. That flag consumes all of stdin, so the body must come from flags. | `using` page |
| Auth has grown beyond API keys: `auth login` (browser OAuth), named profiles (`--profile`), workload identity federation for CI, and cloud gateways (Google Cloud, AWS, Foundry, Bedrock) chosen by flags or env. `auth status` shows which credential wins; `auth print-credentials --access-token` lets curl reuse the login. | README of anthropic-cli; `scripting` page |
| A declarative `apply` command manages resources as files with a lockfile (`claude-lock.json`). It is specific to one API's resources. UNCONFIRMED whether it is a generator feature or hand-written. | `scripting` page |
| Releases add Linux packages (apk, deb, rpm, termux.deb, archlinux) through goreleaser `nfpms`, man pages and completions inside every archive, and Homebrew as a **cask** (`homebrew_casks`), not a formula. Prerelease versions are marked prerelease automatically. | `.goreleaser.yml`, anthropic-cli and openai-cli |
| Vendors add a curl installer (`curl -fsSL .../ant.sh \| sh`) and checksum/attestation verification on top of what the target generates. UNCONFIRMED which part is generated. | quickstart page; openai-cli README |
| Version bumps use release-please markers (`x-release-please-start-version`) in the README. | README of anthropic-cli |

## Candidate generated CLI repositories

| Repo | Ref | Paths |
|---|---|---|
| `anthropics/anthropic-cli` | tag `v2.24.0`, commit `7b83a25` | `cmd/ant/main.go`; `pkg/cmd/*.go`, one file per resource (about 500 endpoints, `.stats.yml` says `configured_endpoints: 499`); `.goreleaser.yml` |
| `openai/openai-cli` | tag `v1.66.1`, commit `83ebbdd` | `cmd/openai/main.go`; `.goreleaser.yml`, `.goreleaser-version`, `.goreleaser-checksums`; `scripts/castiron/generated-files.json` (a list of generated files, so the repo mixes generated and hand-written code) |
| `Increase/increase-cli` | tag `v0.48.0`, commit `eea57ae` | `cmd/increase/main.go`; `pkg/cmd/*.go` (one file per resource); `.goreleaser.yml`, `.stats.yml` |
| `stainless-api/stainless-api-cli` | tag `v0.1.0-alpha.89`, commit `7840ca6` | `cmd/stl/main.go`; `pkg/cmd/*.go`; `.goreleaser.yml`; `pkg/cmd/skill/stl-cli/SKILL.md` (an agent skill shipped inside the binary) |

Pinned in this repo under `test/reference/` (each has a `reference.json` naming the commit and the paths kept:
`cmd/`, `pkg/cmd/`, `internal/`, `scripts/`, `man/`, `completions/`, `.goreleaser.yml`, `.stats.yml`, `go.mod`,
`README.md`, `.github/workflows/`). Tags and licences are from the GitHub API, 2026-12-24:

| Repo | Pinned commit | Latest tag | Licence | Paths |
|---|---|---|---|---|
| `stainless-api/stainless-api-cli` | `7840ca6` (`test/reference/stainless-api-cli-7840ca61`) | `v0.1.0-alpha.89` | Apache-2.0 | `cmd/stl/main.go`, `pkg/cmd/`, `.goreleaser.yml` |
| `trycourier/courier-cli` | `073a3ad` (`test/reference/courier-cli-073a3adb`) | `v6.6.3` | Apache-2.0 | `cmd/courier/main.go`, 87 files under `pkg/cmd/`, `.goreleaser.yml`, `.stats.yml` |
| `run-llama/llama-parse-cli` | `1053fc4` (`test/reference/llama-parse-cli-1053fc40`) | `v1.12.0` | MIT | `cmd/llp/main.go`, 77 files under `pkg/cmd/`, `.goreleaser.yml`, `.stats.yml` |
| `MercuryTechnologies/mercury-cli` | `0de71ea` (`test/reference/mercury-cli-0de71ea3`) | `v0.18.0` | Apache-2.0 | `cmd/mercury/main.go`, 105 files under `pkg/cmd/`, `.goreleaser.yml`, `.stats.yml` |

All four carry the same shape: a thin `cmd/<binary>/main.go`, one Go file per resource in `pkg/cmd/`,
a `.goreleaser.yml` with an `nfpms` block, and a `.stats.yml`. The three extra repos were checked only for
layout, licence and tag; their READMEs and command trees were not read (UNCONFIRMED beyond layout). The
`llama-parse-cli` licence is MIT, so "generated CLIs are Apache-2.0" holds for most, not all.
Sources: https://github.com/anthropics/anthropic-cli,
https://github.com/openai/openai-cli, https://github.com/Increase/increase-cli,
https://github.com/stainless-api/stainless-api-cli.

Layout shared by the generated ones: `cmd/<binary>/main.go` is a thin entry point. `pkg/cmd/` holds one Go
file per resource, named by the concatenated resource path (for example `betaagentversion.go`), plus
shared helpers (`cmdutil.go`, `flagoptions.go`, OS-specific `_unix`/`_windows` files). Beta resources
live under a `beta:` prefix with colon-separated sub-resources.

## Teardown: least brain work to a first working CLI

Concepts and steps a Stainless user needs, in order:

1. A Stainless account and project (hosted, no longer open to new signups since 2026-05-18, see
   [overview](../03-stainless-reference/overview.md)).
2. An OpenAPI spec and a `stainless.yml` that already defines `resources` and `methods`.
3. A published, public production **Go SDK** (`targets.go` on; the CLI wraps it). Without it the CLI
   target fails with `MissingDependencySDK`.
4. `targets.cli` with an optional `binary_name`, default formats and a Homebrew tap block.
5. For distribution: a public `homebrew-*` repo, a fine-grained token stored as
   `HOMEBREW_TAP_GITHUB_TOKEN`, a GitHub environment, and optionally five macOS notarisation secrets.
6. Merge the generated release PR; goreleaser publishes binaries and the cask.

Count: about 4 concepts (project, resource/method tree, Go SDK dependency, publish environment) and up to 7
secrets or settings before an end user can `brew install`. The CLI itself works with no extra
configuration beyond the Go SDK.

## Command design

- Shape: `<binary> <resource>[:<sub-resource>] <method> --flag value`, kebab-case. Anthropic's CLI uses
  colons for nesting (`beta:sessions:events list`). Older docs show spaces; both appear (UNCONFIRMED
  which is the generator default and which is a per-project choice).
- Path parameters and body fields are flags (`--agent-id`, `--model`). Required ones are enforced.
- Structured values: relaxed YAML or JSON. File content: `@path`, with `@file://` for text and `@data://`
  for base64 forced.
- Global flags seen in the three vendor CLIs: `--format`, `--transform`, `--format-error`,
  `--transform-error`, `--raw-output`, `--base-url`, `--debug` (secrets redacted), `--color`/`--no-color`,
  `--profile`, `--api-key-stdin`.
- Meta-commands: `@completion <shell>` (bash, zsh, fish, PowerShell), `@manpages`, `--version`.
- Not seen in generated output: dry-run, retry flags, `--all`/page limits (list endpoints auto-paginate).

## Auth

API key via environment variable (names from `client_settings.opts.*.read_env`), flag, or stdin. Vendors add
OAuth login, profiles and cloud gateways. Keys never need to appear in shell history when stdin or env is
used. OS keychain: UNCONFIRMED for the generated base; the vendor CLIs store a login locally.

## Output formats

`auto`, `json`, `jsonl`, `yaml`, `pretty`, `raw`, `explore`, with GJSON transforms. Details and the
per-method override keys are on the [existing page](../03-stainless-reference/targets/cli.md).

## Distribution

GoReleaser to GitHub Releases (tar.gz for Linux, zip for macOS and Windows, with completions, man pages and
licence in each), nfpm Linux packages, Homebrew cask, `go install`. No npm. Windows via zip or WSL; the
Anthropic docs steer Windows users to WSL for the curl installer.

## Licence, pricing and lock-in

- Generated repos are Apache-2.0 on six of the seven repos above; `llama-parse-cli` is MIT. The licence is the owner's choice.
- Pricing: see [pricing and tiers](../03-stainless-reference/pricing-and-tiers.md). The CLI target needs the
  Go SDK generator, so it counts as another generator (single SDK, docs site or MCP server is one).
- Lock-in: generation ran on Stainless servers. The CLI source is plain Go and builds without Stainless.
  What does not move is the generation pipeline (config to code), the release-PR automation, and the
  Stainless-hosted preview builds.

## Limits

- Needs the Go SDK first; cannot generate a CLI alone.
- Methods dropped with a warning: non-HTTP, cookie parameters, unsupported content types.
- Deep nested bodies are awkward as flags; users fall back to stdin YAML or JSON.
- The first docs and the `stl` CLI called themselves experimental; the repo tags (`alpha.89`) show it.
- Stainless is winding down new signups; docs are redirected (see above).

## Migrating away

To leave Stainless a user keeps the generated repo as is (Apache-2.0, plain Go). To keep regenerating they
need a generator that reads `stainless.yml`, the Go SDK output, the `cli` config keys, the goreleaser
config shape, and the `@completion` and `@manpages` meta-commands. Stainlex covers this in F30; see
[the migration section of the comparison](cli-comparison.md#what-stainlex-should-do-simpler-or-better).
