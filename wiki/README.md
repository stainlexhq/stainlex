---
title: stainlex wiki
project: stainlex — an open-source SDK generator with the full functionality of Stainless
---

# stainlex wiki

**Stainlex is an open-source SDK generator with the full functionality of Stainless.** It takes an OpenAPI spec and a
config, `stainlex.yml`, and writes idiomatic, publish-ready SDKs for TypeScript, Python and Go, an MCP server, a CLI and a
docs site. It also monitors the API. Every SDK comes with retries, pagination, streaming, typed errors, webhooks, generated
tests, a README, a changelog and automated releases. More languages and a Terraform provider are specified for later phases.

**An existing `stainless.yml` is imported once.** `stainlex init` renames it to `stainlex.yml` and keeps its keys. Stainless
announced the end of its hosted generator on 2026-05-18. Stainlex lets those customers adopt their existing SDK repositories,
custom code included, and keep releasing.

---

## If you can only read three files

1. **[What we are building](00-orientation/what-we-are-building.md)**: the whole idea, one page
2. **[Design principles](01-principles/principles.md)**: the ten rules every feature obeys
3. **[Specification index](02-spec/index.md)**: the 50 features, with area, phase and status

That is enough to describe the project accurately and to find any feature.

## If you are migrating from Stainless

Read [migration](04-migration/index.md). Start with the [runbook](04-migration/runbook.md) and the
[key mapping](04-migration/key-mapping.md).

## Full reading order

| # | Page | Why |
|---|---|---|
| 1 | [What we are building](00-orientation/what-we-are-building.md) | The problem, the pipeline, what is decided |
| 2 | [Why now](00-orientation/why-now.md) | The Stainless wind-down and the gap it left |
| 3 | [How stainlex works](00-orientation/how-stainlex-works.md) | One run, ingest to publish |
| 4 | [Success metric](00-orientation/success-metric.md) | Zero breaking changes, as numbers |
| 5 | [Design principles](01-principles/principles.md) | The ten constraints on every feature |
| 6 | [Specification](02-spec/index.md) | The 50 features |
| 7 | [Stainless reference](03-stainless-reference/index.md) | Everything Stainless provided, documented |
| 8 | [Migration](04-migration/index.md) | Moving from Stainless without breaking users |
| 8a | [Competitor reference](03-competitor-reference/index.md) | How Stainless, Speakeasy, Fern, Mintlify and others do MCP, CLI and docs, and how Atlassian and others do status pages |
| 9 | [Build order](05-roadmap/build-order.md) | Six phases. Phases 1–4 make up v1.0 |
| 10 | [Decisions](06-decisions/index.md) | Build vs buy, what is settled, what is open |
| 11 | [Implementation](07-implementation/index.md) | Architecture and stack (proposed) |

Use [the glossary](00-orientation/glossary.md) whenever a term is unfamiliar.

---

## What lives where

| Folder | Contents |
|---|---|
| [`00-orientation/`](00-orientation/index.md) | What stainlex is, why now, how it works, the success metric, the glossary, how to use this wiki |
| [`01-principles/`](01-principles/index.md) | The ten design principles, each with its evidence |
| [`02-spec/`](02-spec/index.md) | **The product specification**: one page per feature, F1 to F50. Each page also serves as a parity checklist |
| [`03-stainless-reference/`](03-stainless-reference/index.md) | Every Stainless feature: config keys, extensions, runtime, 12 targets plus the MCP server, diagnostics, editions, workflow, docs, pricing |
| [`03-competitor-reference/`](03-competitor-reference/index.md) | Phase 3 competitor research: MCP servers, CLIs and docs sites from Stainless, Speakeasy, Fern, Mintlify and others, each with a comparison |
| [`04-migration/`](04-migration/index.md) | Key mapping, compatibility mode, repo adoption, output parity, publishing handover, runbook |
| [`05-roadmap/`](05-roadmap/index.md) | Build order, success criteria, non-goals |
| [`06-decisions/`](06-decisions/index.md) | Build vs buy, decision log D1–D18, open-question trail (none open) |
| [`07-implementation/`](07-implementation/index.md) | Architecture and stack, versioned |
| [`99-method/`](99-method/index.md) | How the research was done, its coverage, and the raw evidence |
| `_exports/` | Generated single-file versions for sharing. **Do not edit.** |

---

## The project in numbers

| | |
|---|---:|
| Features specified | **50** |
| Stainless outputs covered | **13**: 12 targets (8 SDK languages + Terraform, CLI, OpenAPI, SQL) plus the MCP server (a TypeScript option) |
| SDK languages written today | **3** (TypeScript, Python, Go) |
| Top-level `stainless.yml` keys that `stainlex.yml` takes as they are | **21 of 21** documented |
| `stainless.yml` key paths mapped for migration | **451**, none unsupported |
| OpenAPI extensions mapped | **29** (28 `x-stainless-*` + `x-enum-descriptions`) |
| Stainless paid-tier generator features that are free here | **all** (hosted services become self-hosted; Enterprise support services are not offered) |
| Hosted services stainlex depends on | **0** |

---

## Conventions

- **Every page is self-contained.** It opens with its own context.
- **Every folder has an `index.md`** listing its pages with a one-line summary.
- **All cross-references are relative links.**
- **Terms are defined once**, in [the glossary](00-orientation/glossary.md).
- **Pages stay under ~400 lines.**
- **Evidence stays attached to claims.** Every statement about Stainless cites its URL and retrieval date,
  with an archive.org fallback. Stainless docs are paraphrased, never copied. Anything unverified is
  marked UNCONFIRMED.

Reading as an LLM, or editing the wiki? See [how to use this wiki](00-orientation/how-to-use-this-wiki.md).

---

*This specification was researched and written on 2026-10-28, against Stainless documentation as
published after the 2026-05-18 wind-down announcement.*
