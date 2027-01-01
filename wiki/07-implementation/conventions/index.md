---
title: Conventions
---

# Conventions

This folder holds the engineering conventions for **stainlex**, the open-source SDK generator with the
full functionality of Stainless and native `stainless.yml` migration. They are adopted from Amethyst, this
workspace's role-model project, and adapted for a CLI and library. They cover the generator's own source,
not the SDKs it writes.

| Page | What it covers |
|---|---|
| [Code conventions v1](code-conventions-v1.md) | The two kinds of TypeScript in the repo (generator source versus SDK runtime files, which are exempt), file placement by suffix, the size and complexity budget, the strict type rules, errors versus diagnostics, formatting, comments, tests, supply chain, and the gates. |
| [Naming conventions v1](naming-conventions-v1.md) | The naming test, under-naming and over-naming, plain words (SDK model, target writer), verb prefixes, exempt abbreviations, one word per concept, and casing. |
| [The src/test-support/ folder (note, v1)](test-support-folder-note-v1.md) | 2026-11-10: a target's `src/test-support/` holds only `*.spec-support.ts` files, is never imported by production code, and is the one way an artefacts spec reaches a target. Adds a row to §1 of code conventions v1. |
| [Explanations of diagnostics v1](diagnostic-explanations-v1.md) | How to write the page of a diagnostic code: the format of `packages/diagnostics/explanations/`, the spec that runs its examples, and the tone. |

## Phase 2 standards

The [evidence provenance rule](../phase-2-plan-v1.md#appendix-a-2026-11-10-the-evidence-provenance-rule) (D103) governs which files and lines may be cited as Stainless evidence. It applies to every phase 2 fixture, recon and parity claim.
- [code-conventions-amendments-v1](code-conventions-amendments-v1.md): the dated amendments from 2026-11-13 on.
