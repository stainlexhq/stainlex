---
title: Stainless — product overview
sources:
  - https://www.stainless.com/docs/
  - https://www.stainless.com/docs/llms.txt
  - https://www.stainless.com/docs/quickstart-studio/
  - https://www.stainless.com/docs/sdks/publish/
  - https://www.stainless.com/blog/stainless-is-joining-anthropic
  - https://www.stainless.com/pricing
  - https://scalar.com/resources/stainless-wind-down
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
retrieved: 2026-10-28
---

# Stainless — product overview

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page describes Stainless as a product: what went in, what came out,
which parts were hosted, who used it, and where the wind-down stands. The rest of this folder documents each
part in detail ([index](index.md)).

**Sources.** All retrieved 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [HOME] | https://www.stainless.com/docs/ |
| [L] | https://www.stainless.com/docs/llms.txt |
| [QS] | https://www.stainless.com/docs/quickstart-studio/ |
| [PUB] | https://www.stainless.com/docs/sdks/publish/ |
| [BLOG] | https://www.stainless.com/blog/stainless-is-joining-anthropic |
| [PR] | https://www.stainless.com/pricing |
| [SC] | https://scalar.com/resources/stainless-wind-down (a competitor's account) |
| [S] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json |

## What Stainless was

Stainless was a hosted generator. From an OpenAPI spec, it produced SDKs in many languages, plus a docs site,
a CLI, an MCP server and more [HOME]. It was founded in early 2022 [BLOG].

Its pitch was SDKs that read as hand-written: idiomatic in each language, light on dependencies, and kept in
step with the API on every spec change.

## Inputs

| Input | What it carries | Reference |
|---|---|---|
| OpenAPI spec (3.0 or 3.1) | Endpoints, schemas, security. Swagger 2 must be converted first | [OpenAPI extensions](openapi-extensions.md) |
| `stainless.yml` | SDK structure (resources, methods, models), client options, pagination, streaming, README examples, targets, publishing, transforms, editions | [Config reference](config-reference.md) |
| `x-stainless-*` extensions in the spec | Per-operation and per-schema hints | [OpenAPI extensions](openapi-extensions.md) |
| Custom code | Hand-written commits on the SDK's integrated branch | [Repo and release](repo-and-release.md) |

The machine schema for `stainless.yml` was served at `app.stainless.com/config.schema.json`. That URL now
returns HTTP 522. A Wayback capture dated 2026-05-17 survives [S]. It requires `organization`,
`environments`, `resources` and `readme`.

## Outputs

| Output | Target | Stainless maturity | Page |
|---|---|---|---|
| TypeScript SDK | `typescript` (formerly `node`) | GA | [TypeScript](targets/typescript.md) |
| Python SDK | `python` | GA | [Python](targets/python.md) |
| Go SDK | `go` | GA | [Go](targets/go.md) |
| Java and Kotlin SDKs | `java`, `kotlin` | GA (2025-03) | [Java](targets/java.md), [Kotlin](targets/kotlin.md) |
| Ruby SDK | `ruby` | GA (2025-05) | [Ruby](targets/ruby.md) |
| PHP SDK | `php` | GA (2026-01) | [PHP](targets/php.md) |
| C# SDK | `csharp` | GA (2026-01) | [C#](targets/csharp.md) |
| Terraform provider | `terraform` | GA per changelog; the docs banner still said "experimental" | [Terraform](targets/terraform.md) |
| CLI | `cli` | GA (2026-01) | [CLI](targets/cli.md) |
| MCP server | `typescript.options.mcp_server` | Experimental | [MCP](targets/mcp.md) |
| Decorated OpenAPI repo | `openapi` | — | [OpenAPI](targets/openapi.md) |
| PostgreSQL extension | `sql` | Experimental | [SQL](targets/sql.md) |
| Docs site and API reference | Docs Platform | Public beta | [Docs platform](docs-platform.md) |
| Code samples in the spec | `openapi.code_samples` | — | [Docs platform](docs-platform.md) |

**Around each SDK.** Stainless also generated:
- a README and `api.md`;
- tests that run against a mock server;
- a changelog and release PRs;
- CI and publish workflows ([repo and release](repo-and-release.md)).

**Shared runtime behaviour.** Every SDK behaved the same way on retries, timeouts, pagination, streaming,
errors and similar concerns ([SDK runtime features](sdk-runtime-features.md)).

## Hosted pieces

Stainlex must replace each of these locally, or drop it ([P8](../01-principles/principles.md)).

| Hosted piece | What it did | Reference |
|---|---|---|
| Generator service | All generation ran on Stainless servers, triggered from the Studio, the `stl` CLI, the GitHub Action or spec polling | [Platform workflow](platform-workflow.md) |
| Studio | Web editor for the spec and config, with SDK preview, builds, diagnostics, branches and AI commit messages | [Platform workflow](platform-workflow.md) |
| Config repo and staging repos | Stainless-owned git repos, in the `stainless-sdks` org | [Repo and release](repo-and-release.md) |
| Stainless GitHub App (`stainless-app[bot]`) | Pushed code to production repos, opened release and conflict PRs, OIDC for the Action | [Repo and release](repo-and-release.md) |
| Preview package hosting | `pkg.stainless.com` tarballs and staging Maven repos | [Repo and release](repo-and-release.md) |
| Docs hosting | `*.stldocs.app` on Cloudflare, plus the SDKJSON and search APIs | [Docs platform](docs-platform.md) |
| MCP hosting and docs API | `*.stlmcp.com` (deprecated), and the docs-search API behind the MCP docs tool | [MCP](targets/mcp.md) |
| Stainless API | Projects, branches, configs (including `guess`), builds (including `compare`), diagnostics, target outputs, orgs, user [L] | [Platform workflow](platform-workflow.md) |
| Accounts | Organisations, seats, SSO, member sync, billing | [Pricing and tiers](pricing-and-tiers.md) |

## Notable customers

**Named on the Stainless site** [PR][BLOG]:
- Cloudflare
- Letta
- Lithic
- Modern Treasury
- MUX
- OpenAI
- Replicate
- Turbopuffer
- Weights & Biases

**Anthropic** is described as one of Stainless's oldest and closest partners [BLOG].

**Repos used as evidence.** The research for this wiki read generated SDK repos from OpenAI, Anthropic,
Lithic, Courier, Dodo Payments, Arcade and Gitpod ([raw 02](../99-method/raw/02-sdk-runtime-and-targets.md)).

**Reach.** Stainless estimated that about a quarter of professional developers had used an SDK or docs site
it generated [BLOG].

## Wind-down status (as of 2026-10-28)

- **Announcement.** On **2026-05-18**, Stainless announced it was joining Anthropic [BLOG].
- **Products affected.** All hosted products are being wound down, the SDK generator and the Docs Platform
  included [BLOG][SC].
- **Effective immediately.** New signups, projects and SDKs stopped on that day [BLOG].
- **Ownership.** Customers own the SDKs generated so far and may change them freely [BLOG].
- **Transition page.** Transition help is at `app.stainless.com/transition`, which returned HTTP 522 on
  2026-10-28 [BLOG].
- **No shutdown date.** None has been published for existing projects. Nothing has been announced about
  open-sourcing the generator [BLOG].
- **Docs-site customers** must fork their Astro repo out of `stainless-sdks` and take over CI, hosting and
  the domain [SC].
- **The core migration risk.** Regenerating from OpenAPI alone changes an SDK's public surface. Naming,
  namespaces and pagination decisions live in `stainless.yml`, not in the spec [SC]. This is why stainlex
  imports `stainless.yml` once, with `stainlex init`, and keeps its keys ([why now](../00-orientation/why-now.md),
  [F46](../02-spec/f46-stainless-migration.md)).

Full notes: [raw 04](../99-method/raw/04-wind-down-and-prior-art.md) and
[raw 07](../99-method/raw/07-reference-research.md).
