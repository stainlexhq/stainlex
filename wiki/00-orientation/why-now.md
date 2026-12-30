---
title: Why now — the Stainless wind-down
audience: everyone
sources:
  - https://www.stainless.com/blog/stainless-is-joining-anthropic (retrieved 2026-10-28)
  - https://scalar.com/resources/stainless-wind-down (retrieved 2026-10-28; competitor-authored)
  - https://blog.cloudflare.com/forge-open-source-generation-pipeline/ (retrieved 2026-10-28)
---

# Why now — the Stainless wind-down

Stainlex is an open-source SDK generator with the full functionality of Stainless. This page explains why
it is needed now, and why migration from `stainless.yml` is its headline feature rather than a footnote.

Evidence for everything here is in [raw evidence 04](../99-method/raw/04-wind-down-and-prior-art.md).

---

## What happened

| Date | Event |
|---|---|
| **2026-05-18** | Stainless announces it is joining Anthropic and **winding down all hosted products, including the SDK generator**. New signups, projects and SDKs close the same day. |
| same | Customers are told they own the SDKs generated so far and may modify them freely. Transition help is offered at `app.stainless.com/transition` (unreachable when checked on 2026-10-28). |
| same | No shutdown date is given for existing projects. Nothing says the generator will be open-sourced. |
| 2026-09-28 | Cloudflare, previously a Stainless customer, open-sources **Forge**, its own generation pipeline. It does not read `stainless.yml`. |

Archive copies of each source: `https://web.archive.org/web/2026*/<url>`.

---

## What a Stainless customer is left holding

Stainless was a hosted service, so much of what made it work was not in the customer's hands.

| Asset | Where it lived | What happens to it |
|---|---|---|
| `stainless.yml` config | Stainless config repo / Studio | Exportable, but nothing open source reads all of it |
| OpenAPI spec | Customer's own repo | Unaffected |
| **Staging** SDK repos | `stainless-sdks` GitHub org (Stainless-owned) | Go away with the service |
| **Production** SDK repos | Customer's GitHub org | Kept. Their `generated` branch stops moving, and `next` holds generated code mixed with custom code |
| Release automation | Stainless GitHub App (`stainless-app[bot]`) plus release-please in the repo | The bot stops. The workflows stay, but nothing feeds them new generated commits |
| Preview packages | `pkg.stainless.com` | Go away |
| Docs site | `*.stldocs.app`, an Astro project in `stainless-sdks` | Must be forked and self-hosted |
| Hosted MCP servers | `*.stlmcp.com` (already deprecated) | Go away |
| Published packages | npm, PyPI, Maven, RubyGems, NuGet, Packagist, Terraform Registry | Kept, along with every user who depends on them |

[Publishing handover](../04-migration/publishing-handover.md) covers how stainlex replaces each hosted
piece.

---

## Why "just switch generators" breaks users

The OpenAPI spec does not determine an SDK's public surface. A large part of it comes from
`stainless.yml`:

- **Naming**: resource and method names, model names, `custom_casings`, union variant names.
- **Shape**: positional parameters, `$client` methods, sub-resource nesting, unwrapped responses.
- **Behaviour**: pagination schemes, streaming handlers, retry and timeout defaults, idempotency header.
- **Packaging**: package names, module paths, Maven coordinates, client class name, environment-variable
  prefix.

Feeding the same spec to a different generator without that config changes names, parameter structures
and error types. To every downstream user, that is a major-version break. Competing generators other than
Scalar and the Python-only stainful require the config to be re-expressed by hand
([build vs buy](../06-decisions/build-vs-buy.md)).

---

## The gap stainlex fills

No open-source tool found on 2026-10-28 offers all three of the following:

1. **Every Stainless target**: the TypeScript, Python, Go, Java, Kotlin, Ruby, PHP and C# SDKs, plus
   Terraform, the CLI, the MCP server, the OpenAPI target and SQL.
2. **Native `stainless.yml`**: `stainlex init` imports the config once, keeps every key and writes `stainlex.yml`
   ([D5](../06-decisions/decision-log.md), [compatibility mode](../04-migration/compatibility-mode.md)).
3. **Repo adoption**: stainlex takes over an existing Stainless-generated production repository, rebuilds
   its `generated` baseline, and keeps every line of custom code ([repo adoption](../04-migration/repo-adoption.md)).

The bar it is measured against: **a migrated customer regenerates, and their users see no breaking
change** ([success metric](success-metric.md)).
