---
title: CLI generation, Fern
sources:
  - https://buildwithfern.com/learn/cli-generator/get-started/overview
  - https://buildwithfern.com/learn/cli-generator/get-started/quickstart
  - https://buildwithfern.com/post/generate-cli-from-openapi-spec
  - https://buildwithfern.com/post/cli-generator
  - https://github.com/fern-api/fern
  - https://scalar.com/resources/compare/fern
retrieved: 2026-12-24
---

# CLI generation, Fern

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records Fern's **CLI generator**, which turns an OpenAPI
document into a CLI for an API owner's users. Fern does have one, in early access. Research per principles
[P11 and P12](../01-principles/principles.md). Matrix: [cli-comparison](cli-comparison.md).

All URLs retrieved 2026-12-24. Paraphrased, not quoted.

## What it generates

- A **Rust** project that builds to one statically linked binary with no runtime
  (https://buildwithfern.com/learn/cli-generator/get-started/overview).
- Input: OpenAPI 3.x with at least one endpoint; GraphQL introspection schema also mentioned in a search
  summary (UNCONFIRMED on the quickstart). The CLI target takes a **local path**, not a URL.
- Maturity: early access. Enablement requires contacting Fern
  (https://buildwithfern.com/post/generate-cli-from-openapi-spec). Fern has been owned by Postman since
  January 2026 (secondary source, https://scalar.com/resources/compare/fern; UNCONFIRMED first-party).

## Setup and teardown (least brain work)

From https://buildwithfern.com/learn/cli-generator/get-started/quickstart:

1. Install the Fern CLI (v5.207.0 or later) with npm, and a stable **Rust toolchain**.
2. `fern init --openapi <spec> --organization <org>`: creates `fern/` with `sdk-config.yml` pointing at a
   copy of the spec. Security schemes in the spec become the credentials the CLI reads.
3. Add a target with `language: cli`, a `generation.binaryName`, and an `output` block
   (`delivery: files`, `path`).
4. `fern generate --target cli`. Output is a full Rust project.
5. `cargo build` then `--help`.

Concepts: Fern org, `sdk-config.yml` (new format; older `generators.yml` needs a migration guide),
targets, Rust toolchain, early-access enablement. About 5 concepts and 3 tools (node, Fern CLI, cargo).
Local generation is possible (`--local`, per a search summary, UNCONFIRMED on the page read) so the spec need
not be sent to Fern.

## Config keys (`sdk-config.yml`)

`schemaVersion` (`sdk-config/v1`), `sdkName`, `sdkVersion`, `source.specs[]` (`id`, `type: openapi`,
`path`), `targets[]` (`language`, `generation`, `output`), optional `generatorVersion` (default newest).
Shared auth and package settings are declared once and inherited. CLI-specific keys live on a separate
reference page not read.

## Command design

- Top-level commands from OpenAPI **tags**; subcommands from operations. Names follow `operationId` by
  default and can be renamed through Fern config or overlays.
- Built-ins: `auth`, `completion`, `man`, `errors`.
- Pagination `--page-all`, field selection `--query`, a dry-run mode (overview page).
- Overrides and overlays rename commands, hide endpoints, patch metadata without editing the spec.
- Multi-spec merging: one binary can drive several APIs. Custom commands add local workflows.
- A search summary says a `custom.rs` file survives regeneration (UNCONFIRMED: a second page says it does
  not mention one).
- Commands and help are available as structured JSON for runtime discovery; inputs validated before send.

## Auth

Flags from the spec's security schemes (bearer, API key, OAuth). Login by browser or device code, stored
credentials, and profiles to switch accounts (overview and blog pages).

## Output formats

Table in a terminal, JSON when piped; `--format` global or per command. Errors are structured (kind,
retryable flag, exit code). Exit-code table: UNCONFIRMED.

## Distribution

npm, GitHub Releases, Homebrew, Scoop, plus shell and PowerShell installers; signed binaries for macOS,
Linux, Windows (blog). Publishing config keys: UNCONFIRMED (guide not read). Fern can open a PR against
the CLI repo when the spec changes, and each CLI release maps to a specific API version.
Docs integration: per-endpoint CLI snippets in the Fern API reference.

## Licence, pricing and lock-in

- `fern-api/fern` is Apache-2.0 (GitHub API, 2026-12-24). Fern describes itself as open-core; whether the
  CLI generator source is in that repo is UNCONFIRMED.
- Pricing: no published price for the CLI generator. Search summaries say SDK generation is sold per SDK,
  annual, through sales, with free SDKs for TypeScript and Python up to 200 endpoints. UNCONFIRMED.
- Lock-in: low on the output (plain Rust project), medium on workflow (the config, overlays, early-access
  gate, docs integration).

## Limits

- Early access, gated. Rust toolchain needed to build.
- OpenAPI only, local file only.
- Sparse public detail on flags and exit codes.

## Migrating away

A user keeps the Rust source. To keep regenerating elsewhere they need tag-based command layout,
`operationId` naming with overrides, the `auth`/`completion`/`man`/`errors` built-ins, table-or-JSON
auto-switching, and the npm plus Scoop publish set. Nothing imports from `stainless.yml`.
