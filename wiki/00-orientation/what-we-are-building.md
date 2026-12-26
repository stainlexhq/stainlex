---
title: What we are building
audience: everyone — read this first
---

# What we are building

**Stainlex is an open-source SDK generator with the full functionality of Stainless.** You give it an
OpenAPI spec and a config file, and it produces idiomatic, publish-ready SDKs. Those SDKs come with
retries, pagination, streaming, typed errors, webhooks, generated tests, a README, a changelog and
automated releases. It also generates a Terraform provider, a CLI and an MCP server, and keeps any
hand-written code in the SDK repos intact across every regeneration.

Its defining feature is that **an existing `stainless.yml` is already a valid stainlex config.**
Teams who generated their SDKs with Stainless can point stainlex at the config and spec they already
have, adopt the SDK repositories they already own, and keep shipping releases. Their users see no
breaking change.

---

## The problem

Stainless was the generator behind the SDKs of OpenAI, Anthropic, Cloudflare, Lithic and many others.
It ran as a hosted service: the config lived in Stainless's Studio, generation happened on Stainless's
servers, and a GitHub App pushed the output into each customer's repositories.

On **2026-05-18** Stainless announced it was joining Anthropic and winding down all of its hosted
products, the SDK generator included. New projects closed that day. Customers kept the SDKs they had
already generated, but the machinery that regenerates them is going away
([why now](why-now.md) has the detail and sources).

That leaves every Stainless customer holding:

- a `stainless.yml` that encodes years of naming, pagination, auth and README decisions, none of which the
  OpenAPI spec expresses;
- production SDK repositories whose `next` branch mixes generated code with hand-written customisations;
- published packages on npm, PyPI, Maven Central and other registries, with users who depend on today's
  public surface.

Regenerating from OpenAPI alone with a different tool changes names, parameter shapes and error types,
which breaks those users. **The config is the asset, and nothing open source honours all of it.**

---

## The shape of the answer

Stainlex is a local-first pipeline. Every step runs on your machine or in your CI; nothing depends on a
hosted service:

```
OpenAPI spec ─┐
              ├─▶ ingest ─▶ transform ─▶ normalise ─▶ SDK model ─▶ target writers ─▶ format ─▶ SDK repos
stainless.yml ┘     (F1)       (F5)         (F7)             (F20–F33)                    (F37)
                         diagnostics (F4) at every step
```

[How stainlex works](how-stainlex-works.md) walks through each stage.

On top of the pipeline sit the workflows Stainless ran for you:

- preserving custom code across regenerations ([F37](../02-spec/f37-custom-code-preservation.md));
- release PRs and changelogs ([F38](../02-spec/f38-versioning-and-release.md));
- publishing to every registry ([F39](../02-spec/f39-publishing.md));
- preview builds on every spec pull request ([F40](../02-spec/f40-preview-builds-and-ci.md));
- breaking-change detection ([F41](../02-spec/f41-breaking-change-detection.md)).

You drive it through a CLI ([F42](../02-spec/f42-stainlex-cli.md)), a self-hosted Studio web UI
([F43](../02-spec/f43-studio.md)) and an editor language server ([F44](../02-spec/f44-language-server.md)).

---

## What "full functionality" means, concretely

The [Stainless reference](../03-stainless-reference/index.md) documents everything Stainless provided. The
[specification](../02-spec/index.md) turns each item into a stainlex feature with acceptance criteria:

| Area | Stainlex features |
|---|---|
| Core pipeline | OpenAPI ingestion, config schema, editions, diagnostics, transforms, resource/method mapping, model naming, `x-stainless-*` extensions, config bootstrap |
| SDK runtime (in every SDK) | client options and environments, auth, retries/timeouts/idempotency, pagination, streaming and WebSockets, file uploads, error hierarchy, webhooks, escape hatches, serialisation |
| Targets | TypeScript, Python, Go, Java, Kotlin, Ruby, PHP, C#, Terraform, CLI, MCP server, OpenAPI (decorated spec), SQL |
| Generated artefacts | README, `api.md`, repo scaffolding, generated tests and mock server, code samples |
| Workflow | custom-code preservation, versioning and releases, publishing, preview builds, breaking-change detection |
| Platform | `stainlex` CLI, self-hosted Studio, language server, docs site, Stainless migration |

**Every feature Stainless sold on a paid tier is free here.** That includes OAuth client credentials,
webhook verification, mock-server tests, breaking-change detection, generator pinning and removing
attribution ([P10](../01-principles/principles.md)).

---

## What is decided

| | |
|---|---|
| Licence | Apache-2.0 ([D9](../06-decisions/decision-log.md)); "stainlex" is a working title pending a trademark search ([D10](../06-decisions/decision-log.md)) |
| Generator written in | TypeScript on Node ([D2](../06-decisions/decision-log.md)) |
| First-release SDK targets | TypeScript, Python, Go ([D3](../06-decisions/decision-log.md)) |
| Interfaces in v1 | CLI **and** self-hosted Studio ([D4](../06-decisions/decision-log.md)) |
| Config compatibility | `stainlex.yml` accepts every documented `stainless.yml` key ([D5](../06-decisions/decision-log.md)) |
| Build or adopt | Standalone, not built on Cloudflare Forge ([D8](../06-decisions/decision-log.md), [build vs buy](../06-decisions/build-vs-buy.md)) |

---

## Where to go next

- [Why now](why-now.md): the wind-down and what it leaves customers holding
- [How stainlex works](how-stainlex-works.md): the pipeline, stage by stage
- [Success metric](success-metric.md): what "full functionality" and "easy migration" mean as numbers
- [Design principles](../01-principles/principles.md): the twelve rules every feature obeys
- [Specification](../02-spec/index.md): all 46 features
