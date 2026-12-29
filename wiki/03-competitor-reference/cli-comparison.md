---
title: CLI generation, comparison matrix
sources:
  - https://github.com/anthropics/anthropic-cli
  - https://github.com/openai/openai-cli
  - https://www.speakeasy.com/docs/cli-generation/create-cli
  - https://buildwithfern.com/learn/cli-generator/get-started/quickstart
  - https://rest.sh/docs/reference/openapi-cli-integration/
  - https://openapi-generator.tech/docs/generators/bash/
  - https://learn.microsoft.com/en-us/openapi/kiota/support
retrieved: 2026-12-24
---

# CLI generation, comparison matrix

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page sets the CLI-for-your-API generators side by side and ends
with recommendations for stainlex's CLI target ([F30](../02-spec/f30-cli-target.md)). Per-competitor detail:
[Stainless](cli-stainless.md), [Speakeasy](cli-speakeasy.md), [Fern](cli-fern.md),
[others](cli-others.md). Research per [P11 and P12](../01-principles/principles.md). Retrieved 2026-12-24.
UNCONFIRMED marks anything not read from a first-party page.

## Matrix

| | Stainless | Speakeasy | Fern | Restish | OpenAPI Gen `bash` | Kiota CLI | APIMatic |
|---|---|---|---|---|---|---|---|
| Generates a CLI for your API | yes | yes | yes | no, runtime | yes, a script | yes, C# code | no |
| Output language | Go | Go (Cobra) | Rust | Go (tool) | Bash + cURL | C# | n/a |
| Maturity | GA 2026-01 | beta (2026-03) | early access | v2.3.0 | stable | UNCONFIRMED, likely experimental | n/a |
| Needs an SDK first | yes, Go SDK | yes, Go SDK | not stated | no | no | no | n/a |
| Setup steps | account, config, Go SDK, publish env | account, quickstart, 3 names | org, `sdk-config.yml`, Rust, access | none for owner | one generate call | host .NET project, 2 NuGet packages | n/a |
| Config file | `stainless.yml` | `.speakeasy/gen.yaml` | `sdk-config.yml` | `x-cli-*` in spec | generator options | CLI flags | n/a |
| Command tree | resource/method from config | tag, stutter removed | tag, then `operationId` | `operationId`, flat | operation | request-builder path | n/a |
| Body input | flags, relaxed YAML, stdin merge, `@file` | flags, `--body`, stdin, byte fields | typed flags, JSON | shorthand, `@file` | cURL args | UNCONFIRMED | n/a |
| Output formats | auto, json, jsonl, yaml, pretty, raw, explore | pretty, json, yaml, table, toon | table, JSON | table, filters | cURL raw | UNCONFIRMED | n/a |
| Filter language | GJSON `--transform` | jq `--jq` | `--query` | shorthand filter | none | none | n/a |
| Pager / explorer | pager, fold TUI | explorer TUI | UNCONFIRMED | pager UNCONFIRMED | none | none | n/a |
| Dry run | not seen | `--dry-run` | yes | UNCONFIRMED | no | no | n/a |
| Agent mode | skill file in some repos | auto-detect, TOON, `llms.txt` | agent skills, JSON help | no | no | no | n/a |
| Auth | env, flag, stdin; vendors add OAuth login, profiles | flag, env, keychain, config; OAuth | spec schemes, browser/device login, profiles | schemes, profiles, mTLS | env key, basic | providers | n/a |
| Completion / man | bash, zsh, fish, pwsh; man | bash, zsh, fish, pwsh; man not seen | `completion`, `man` | completion | bash, zsh (opt) | none seen | n/a |
| Distribution | GoReleaser, brew cask, nfpm, `go install` | GoReleaser, brew, WinGet, nfpm, scripts | npm, Releases, brew, Scoop, curl | brew, releases, Docker | file | dotnet | n/a |
| Signing | optional macOS notarise | GPG checksums | signed binaries | UNCONFIRMED | no | no | n/a |
| Licence of tool | proprietary service | AGPL-3.0 generator | Apache-2.0 repo | MIT | Apache-2.0 | MIT | commercial |
| Licence of output | Apache-2.0 | **AGPL or paid token** | UNCONFIRMED | n/a | user's | user's | n/a |
| Price | gone: no new signups | quote, one-target free tier UNCONFIRMED | quote | free | free | free | commercial |
| Lock-in | generation pipeline | licence plus config | early access plus config | none | none | none | hosted |

## Where each wins

- **Stainless**: breadth of real shipped CLIs (Anthropic, OpenAI, Increase), per-method format and filter
  defaults, packaging in the box (completions and man pages in every archive).
- **Speakeasy**: agent mode, `--dry-run`, keychain, retry and pagination flags, most documented knobs.
- **Fern**: Rust single binary, device-code login, npm and Scoop, docs snippets, PRs on spec change.
- **Restish**: zero work for the API owner; the spec carries the hints.

## What stainlex should do simpler or better

**Recommendations, not decisions.** Each is for the F30 design stage to accept or reject.

1. **Make the CLI independent of a published SDK.** Stainless and Speakeasy both make the user publish a Go
   SDK first (a hard dependency, one more repo, one more generator to pay for). Generate the CLI from the same
   IR as the Go target and bundle the client in the CLI module, so `targets.cli` works alone. Fern's
   Rust project shows the SDK need not be separate (not stated either way, UNCONFIRMED).
2. **Zero-config first run.** The target should work with no `targets.cli` block: binary name from the repo,
   resource tree from `resources`, envs from `client_settings`. Competitors need 3 prompts (Speakeasy) or a
   target block with output path (Fern). Ask nothing the config already answers (principle P11).
3. **Keep the Stainless config contract exactly** (`binary_name`, `default_format`, per-method
   `cli.format` and `cli.filter`, `publish.homebrew`), so a migrating user changes nothing (P12). Accept the
   unconfirmed keys leniently instead of failing.
4. **Adopt the best defaults seen across rivals, in one tool:**
   - format by context: explorer on a terminal for list and retrieve, JSON when piped (Stainless);
   - automatic agent-friendly behaviour when stdin or stdout is not a terminal or an agent is detected:
     no prompts, compact structured output, structured errors, exit code 1 (Speakeasy, Stainless);
   - `--dry-run` and `--debug` with secret redaction (Speakeasy);
   - `--transform` with GJSON per item and `--raw-output` (Stainless); do not add a second filter language.
5. **Secrets never on the command line.** Support env, `--api-key-stdin`, and OS keychain in one fixed
   precedence (flag, env, keychain, config), the Speakeasy order, with `auth status` explaining which won
   (the Anthropic CLI pattern).
6. **Ship the release pipeline as a file the user already understands**: a goreleaser config, a GitHub
   Actions workflow, an `install.sh`/`install.ps1`, completions and man pages in every archive. Make Homebrew
   a cask or formula from one key, and leave macOS notarisation optional with a clear skip.
7. **Resolve the licence question in the user's favour.** Speakeasy's output is AGPL or a paid token that
   expires in 30 days; Stainless's output is Apache-2.0. Stainlex's output exception (D128) already covers
   this; state it in the CLI README and `--version` output so no CLI user ever sees a licence prompt.
8. **Cheap lock-out insurance**: generated CLIs should be plain, readable Go with no stainlex runtime
   import, so leaving stainlex needs no rewrite (P12). A user who leaves can keep the repo as it stands.
9. **Fix the silent gaps rivals leave**: surface a diagnostic when an operation cannot become a command
   (Stainless already warns for non-HTTP, cookie and content type); document deep-body fallback to stdin YAML.
10. **Spec-level hints are a cheap override layer.** Restish's `x-cli-name`, `x-cli-aliases`,
    `x-cli-description` give owners naming control with no generator config. Consider reading the same
    names alongside `stainless.yml`, as an optional extension. Not required for parity.

## Open questions for the design stage

- Colon or space for nested resources (Anthropic uses colons)? Pick the Stainless default and confirm.
- Does GA parity need the explorer TUI at launch, or can `--format explore` come second?
- Keychain support in pure Go adds cgo or per-OS code; is it worth it before the first release?
