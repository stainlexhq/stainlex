---
title: CLI generation, other tools
sources:
  - https://rest.sh/
  - https://rest.sh/docs/reference/openapi-cli-integration/
  - https://github.com/rest-sh/restish
  - https://openapi-generator.tech/docs/generators/bash/
  - https://github.com/OpenAPITools/openapi-generator
  - https://learn.microsoft.com/en-us/openapi/kiota/support
  - https://learn.microsoft.com/en-us/openapi/kiota/quickstarts/cli
  - https://github.com/microsoft/kiota
  - https://docs.apimatic.io/apimatic-cli/commands/
  - https://github.com/danielgtaylor/openapi-cli-generator
retrieved: 2026-12-24
---

# CLI generation, other tools

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page covers the other tools that turn an OpenAPI document into a
command line for an API's users: Restish, the OpenAPI Generator `bash` target, Microsoft Kiota's CLI target,
and APIMatic (which turns out not to generate one). Research per principles
[P11 and P12](../01-principles/principles.md). Matrix: [cli-comparison](cli-comparison.md).

All URLs retrieved 2026-12-24. Paraphrased, not quoted.

## Restish (runtime, no generation)

- **What it is.** A general CLI for REST-ish APIs in Go. It reads an API's OpenAPI description at runtime and
  builds commands then; nothing is generated or compiled by the API owner
  (https://rest.sh/, https://rest.sh/docs/reference/openapi-cli-integration/). Latest release seen:
  v2.3.0, 2026-06-30 (GitHub API).
- **Setup.** Install (Homebrew, GitHub releases, Docker, source), register the API (`api configure`, the
  guide page was not read so the exact flow is UNCONFIRMED), then `api sync` caches operation metadata.
- **Teardown.** The API owner does nothing but publish an OpenAPI document. The user installs Restish and
  points it at the API. Zero generator concepts for the owner; but the product is Restish, not the owner's
  brand.
- **Command design.** Each operation uses its `operationId`, else method plus path. Required path params
  become positional arguments, then other required params; optional params are flags; arrays repeat.
  Layout is flat by default; tag grouping is opt-in. Spec extensions `x-cli-name`, `x-cli-aliases`,
  `x-cli-description`, `x-cli-config` let the API owner rename, alias, describe and add auth prompts.
- **Input.** JSON bodies use Restish's shorthand syntax; `@file` for whole bodies; form and multipart
  supported; `--rsh-generate-body` prints an example body. Schema validation only with `--rsh-validate`,
  JSON bodies only.
- **Auth.** Derived from OpenAPI security schemes: API keys, OAuth, mTLS (via TLS settings); saved
  profiles; `--rsh-auth` picks one alternative; a missing credential fails before sending.
- **Output.** Status, headers and a formatted body by default; `-o table` with `--rsh-columns`, and `-f`
  filters (for example `body.basics.{name,label}`) per its README. Other formats UNCONFIRMED.
- **Distribution.** Homebrew tap, releases, Docker, plugins (hook, command, TLS signer).
- **Licence.** MIT per the GitHub API; the website footer says all rights reserved. Free.
- **Limits.** Cross-origin server URLs and external `$ref` documents are blocked unless allowed; schemas
  guide help and completion but are not enforced; users need Restish installed; no branded binary, no man
  pages or release pipeline for the owner. Its predecessor `openapi-cli-generator` is superseded by it
  (https://github.com/danielgtaylor/openapi-cli-generator).
- **Migrating away.** Nothing to migrate; honour the same `x-cli-*` extensions to ease moving users.

## OpenAPI Generator, `bash` target

- **What it generates.** A single **Bash script** that calls the API through cURL, stable status
  (https://openapi-generator.tech/docs/generators/bash/). No other CLI generator was found in the project
  docs read. The 50+ other client generators emit libraries, not command lines (secondary report).
- **Config.** Options for env var names (API key, basic auth, host), default cURL options, script name,
  optional Bash and Zsh completion scripts (off by default), parameter ordering.
- **Setup.** `openapi-generator-cli generate -g bash -i spec.yaml -o out` (the command shape is from general
  knowledge of the tool, UNCONFIRMED on this page). Needs Java, Docker or the npm wrapper.
- **Auth.** API key and basic auth through env vars. No OAuth2 flows, no OpenID Connect, no AWS signing.
- **Limits (documented).** No `allOf`/`anyOf`/`oneOf`, no UUID or null types, no multiple servers, no
  parameterised servers, no protobuf. Output is cURL-bound: no pager, no structured output formats.
- **Distribution.** A script file; the owner packages it. No binaries, no Homebrew.
- **Licence.** Apache-2.0 (GitHub API); free; templates overridable.
- **Migrating away.** Easy to leave: a script is the whole product. Hard to match what Stainless offers.

## Microsoft Kiota, CLI target

- **What it generates.** `kiota generate -l CLI ...` writes **C#** command code built on
  `System.CommandLine`, which a .NET project compiles; the project references `Microsoft.Kiota.Bundle` and
  `Microsoft.Kiota.Cli.Commons` (prerelease) (https://learn.microsoft.com/en-us/openapi/kiota/quickstarts/cli,
  retrieved via search summary). The tutorial pairs it with Microsoft identity sign-in.
- **Maturity.** The main README's language table does not list CLI; the support page defines stable,
  preview and experimental and points to `kiota info` for per-language status. CLI status is UNCONFIRMED;
  treat as experimental. The quickstart pages were last seen as about two years old.
- **Setup.** Install the Kiota tool, write or fetch an OpenAPI description, run `generate` with `-l CLI`,
  add the two NuGet packages, wire the root command in `Program.cs`, `dotnet build`. About 5 steps, and
  .NET knowledge.
- **Command design.** Derived from the URL path structure (Kiota's request-builder tree), not from tags.
  Detail UNCONFIRMED.
- **Auth.** Kiota authentication providers (API key, Azure, anonymous). Interactive login for Microsoft
  identity is in the tutorial.
- **Output / distribution.** Output formats UNCONFIRMED; distribution is whatever the .NET project does
  (dotnet tool, self-contained publish). No generated release pipeline seen.
- **Licence.** MIT, free (GitHub API).
- **Limits.** Developer must own the host project; experimental; no generated completion or man pages seen.
- **Migrating away.** Generated C# stays; command naming differs from tag-based CLIs.

## APIMatic

- `apimatic` (npm `@apimatic/cli`) is a CLI **for driving APIMatic's hosted SDK generation**: for example
  `apimatic sdk generate --language=python --destination=./sdk`, also `portal generate` and
  `plugin generate` (https://docs.apimatic.io/apimatic-cli/commands/, via search summary).
- It does **not** generate a command line for the API. Languages: C#, Java, PHP, Python, Ruby, TypeScript,
  Go. Commercial, hosted. Nothing to compare on command design, auth or distribution.

## Other names seen, not assessed

Search results also named OpenAPI Commander (Node.js CLI from an OpenAPI definition), CLI Printing Press
(agent-first Go CLIs plus skills and MCP servers) and Agentify (OpenAPI to agent-ready formats including a
CLI). Nothing was fetched from first-party pages: all UNCONFIRMED. They show a trend: generated CLIs are
sold as an agent interface (see the Speakeasy and Fern pages).

## Takeaways from this group

1. The open, no-cost alternatives split in two: **runtime** tools (Restish, spec read at use time) and
   **script** generators (Bash/cURL). Neither gives an API owner a branded, releasable binary.
2. Restish's `x-cli-*` extensions are the only vendor-neutral, in-spec CLI hints seen.
3. Kiota's CLI target needs a host project and is not promoted; it is not a turnkey comparison.
