---
title: Orientation
---

# Orientation

**Start here.** Stainlex is an open-source SDK generator with the full functionality of Stainless. Its
defining feature is that an existing `stainless.yml` is already a valid stainlex config, so teams left
behind by the Stainless wind-down can keep regenerating and releasing their SDKs without breaking their
users.

| Page | What it covers |
|---|---|
| [What we are building](what-we-are-building.md) | The whole idea on one page: the problem, the pipeline, what "full functionality" means, and what is already decided. **Read this first.** |
| [Why now](why-now.md) | The 2026-05-18 Stainless wind-down, what customers are left holding, why switching generators breaks users, and the gap stainlex fills. |
| [How stainlex works](how-stainlex-works.md) | One generation run end to end, from ingest to publish, with the feature that owns each stage, and where a migrating Stainless customer enters. |
| [Where stainlex excels](where-stainlex-excels.md) | Completion at the phase 2 close (52% of features built, 70% working), the six strengths with their evidence and limits, the competitor comparison, and where competitors lead today. |
| [Success metric](success-metric.md) | Zero breaking changes for migrated users, plus eight supporting metrics (config acceptance, runtime conformance, determinism…) with v1.0 targets. |
| [Glossary](glossary.md) | Every term used across the wiki, defined once. |
| [How to use this wiki](how-to-use-this-wiki.md) | Reading orders for people and LLMs, conventions, what lives where, and the feature-page template. |

---

## The shortest possible summary

Stainless generated idiomatic SDKs from an OpenAPI spec plus a `stainless.yml`, but it ran as a hosted
service, and that service is being wound down. The config file is what fixes each SDK's public surface:
its names, shapes, pagination and packaging. No open-source tool honours all of it.

Stainlex is a local-first, open-source rebuild of the whole product:

- every target, from TypeScript to Terraform;
- every runtime feature;
- custom-code preservation, releases and publishing, and preview builds;
- a CLI and a self-hosted Studio.

It imports `stainless.yml` once, with `stainlex init`, and it adopts existing SDK repositories with their custom code
intact.

---

## Where to go next

- [The 50 features](../02-spec/index.md): the specification
- [The ten design principles](../01-principles/principles.md): the rules every feature obeys
- [The Stainless reference](../03-stainless-reference/index.md): what Stainless actually did
- [Migration](../04-migration/index.md): moving a Stainless customer across
- [Build order](../05-roadmap/build-order.md): what gets built when
