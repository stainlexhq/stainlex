---
title: Migration importers — the common shape, and a teardown of competitors' "migrate to us" stories
sources:
  - ../06-decisions/decision-log-phase-3-v2.md (D166)
  - from-stainless-files-v1.md
  - from-fern-v1.md
  - from-speakeasy-v1.md
  - from-mintlify-readme-v1.md
  - compatibility-mode.md
  - https://buildwithfern.com/lp/leave-stainless (retrieved 2026-12-24)
  - https://buildwithfern.com/lp/leave-speakeasy (retrieved 2026-12-24)
  - https://buildwithfern.com/learn/cli-api-reference/cli-reference/general-commands (retrieved 2026-12-24)
  - https://www.speakeasy.com/docs/speakeasy-reference/extensions (retrieved 2026-12-24)
  - https://www.speakeasy.com/docs/sdks/manage/migrate/workflow-migration (retrieved 2026-12-24)
  - https://news.ycombinator.com/item?id=48202774 (retrieved 2026-12-24, via search summary only)
  - https://scalar.com/resources/migration/stainless (retrieved 2026-12-24, via search summary only)
  - https://www.mintlify.com/docs/migration/fern (retrieved 2026-12-24)
  - https://www.stainless.com/docs/migrate/ (retrieved 2026-12-24; redirects to https://www.anthropic.com/news/anthropic-acquires-stainless)
  - https://github.com/OpenAPITools/openapi-generator-cli (README, retrieved 2026-12-24)
  - https://github.com/OpenAPITools/openapi-generator/blob/master/docs/customization.md (retrieved 2026-12-24)
  - https://learn.microsoft.com/en-us/openapi/kiota/using (retrieved 2026-12-24)
retrieved: 2026-12-24
---

# Migration importers — overview

[D166](../06-decisions/decision-log-phase-3-v2.md) makes `stainlex.yml` the one config stainlex relies on,
and says importers for Stainless, Fern, Speakeasy, Mintlify and others all write it. This page defines the
shape every importer shares (detect, convert, report, move or delete files, dry-run), tears down how each
competitor tells its own "migrate to us" story, and ends with recommendations. The per-source detail is on
[from Stainless](from-stainless-files-v1.md), [from Fern](from-fern-v1.md),
[from Speakeasy](from-speakeasy-v1.md) and [from Mintlify and ReadMe](from-mintlify-readme-v1.md). The
measure throughout is [P11](../01-principles/principles.md) (least brain work to use) and P12 (make leaving
competitors easy).

---

## 1. Teardown: how competitors sell "migrate to us"

| Vendor | What they publish | Mechanism | Brain work left to the user |
|---|---|---|---|
| **Fern**, from Stainless | A landing page: spec import with `x-stainless-*` "translated", surface mirrored, custom code kept via Fern Replay, old and new SDK shipped at the same npm coordinate, "OpenAPI Overlays and Fern Overrides replace Stainless configs"; 5–10 business days, a Fern engineer embedded (https://buildwithfern.com/lp/leave-stainless) | **People, not a tool.** No published converter for `stainless.yml` | Low effort, high dependency: the user waits on Fern's engineers and cannot rehearse it alone |
| **Fern**, from Speakeasy | The same page shape, with `gen.yaml` and overlays as inputs (https://buildwithfern.com/lp/leave-speakeasy) | People | Same |
| **Fern**, from Mintlify / ReadMe docs | Real converters: `fern init --mintlify <mint config>`, `fern init --readme <site URL>` (Fern general commands) | Tool, then a manual pass | Moderate: components and URLs by hand |
| **Speakeasy**, from Stainless | No migration page found. A Speakeasy engineer on Hacker News described converting `stainless.yml` into OpenAPI Overlays as not fully deterministic, mostly done by a coding agent with a few prompts, plus help rebuilding cloud workflows as CLI / Action ones (https://news.ycombinator.com/item?id=48202774; seen through a search summary, wording UNCONFIRMED) | Agent-assisted, unpublished | High: the user drives an agent and checks its output |
| **Speakeasy**, its own legacy | `speakeasy migrate` writes `.speakeasy/workflow.yaml` and updates the generation workflow (https://www.speakeasy.com/docs/sdks/manage/migrate/workflow-migration) | Tool, two files | Very low; a good model for "one command, list of changed files" |
| **Speakeasy**, other vendors' extensions | `x-speakeasy-extension-rewrite` reads a foreign extension as a Speakeasy one without editing the spec (https://www.speakeasy.com/docs/speakeasy-reference/extensions) | Config alias | Very low; the best idea in the field for spec extensions |
| **Mintlify**, from Fern / ReadMe / others | Per-source checklists plus a scraper (`@mintlify/scraping`) and agent-assisted conversion (https://www.mintlify.com/docs/migration/fern) | Checklist + scraper | Moderate |
| **Scalar**, from Stainless | Says it reads `stainless.yml` directly but has no equivalent for `openapi.transforms`, Terraform, `edition`, `readme` (competitor page, seen only through a search summary; [raw 08 §7](../99-method/raw/08-migration-research.md) records the same from 2026-10) | Partial reader | Moderate: the missing keys are silent gaps |
| **Stainless**, from Fern / others | Guides under `stainless.com/docs/migrate/` mapping `generators.yml` to `stainless.yml` after `fern export` | Guide | Gone: the URL now redirects to Anthropic's acquisition post (retrieved 2026-12-24) |

**What wins, by P11:** one command, a dry run that lists every changed file, an alias for foreign spec
extensions instead of a spec rewrite, and a report that names each gap. **What loses:** "our team migrates
you" (not rehearsable, not open source), agent prompting (not deterministic, [P3](../01-principles/principles.md)),
and silent partial readers (violates [P1](../01-principles/principles.md)).

Stainlex's advantage on Stainless is already structural: it reads every documented key and adopts the repo
([key mapping](key-mapping.md), [repo adoption](repo-adoption.md)). For Fern and Speakeasy it can beat the
people-based offers with a deterministic converter whose output a user can diff before trusting it.

---

## 2. The common importer shape

One command, one pipeline, one source adapter per competitor:

```
stainlex migrate [--from stainless|fern|speakeasy|mintlify|readme|openapi-generator|kiota] [--write] [--yes]
```

(Command and flag names UNCONFIRMED; `stainlex migrate` exists today for Stainless only, [F46](../02-spec/f46-stainless-migration.md).)

| Step | What happens | Rules |
|---|---|---|
| 1. **Detect** | Find the source by its marker files, walking up from the current directory | Markers: `stainless.yml` / `*.stainless.yml` / `.stainless/workspace.json`; `fern/fern.config.json`; `.speakeasy/workflow.yaml` or `gen.yaml`; `docs.json` / `mint.json`; ReadMe has no local marker (needs `--from readme` and an export); `openapitools.json` or `.openapi-generator/`; `kiota-lock.json`. Two sources found: Fatal unless `--from` picks one ([P6](../01-principles/principles.md): never pick silently) |
| 2. **Read** | Parse the source files into a source model | Read-only; network only for a spec URL the user named; no vendor registry calls (they need vendor credentials) |
| 3. **Convert** | Map each concept to `stainlex.yml` keys using the per-source tables | Spec never edited. Spec-level changes become `openapi.transforms` with a `reason` naming the source file and line. Foreign extensions are read through an alias table, not rewritten |
| 4. **Report** | Every source item lands in exactly one bucket: mapped, mapped with transform, cannot map | Each "cannot map" item has a stable diagnostic code (proposed `Import/*` family), its source location, and a next step. Same format as today's migration report ([compatibility mode §6](compatibility-mode.md)); `--format json` for CI |
| 5. **Plan files** | List every file to create, move (`git mv`), rewrite or delete, and every out-of-repo step (secrets, GitHub App, branch protection, registry trust) as a checklist | Out-of-repo steps are never automated |
| 6. **Dry run (default)** | Print 4 and 5; write nothing | Exit code non-zero when any Error exists, so CI can gate |
| 7. **Write** (`--write`) | Apply 5 in one commit-ready working-tree change | Refuse on a dirty tree for touched files; never delete untracked files; ask once in a terminal, `--yes` in CI; `stainless.yml` and other source files removed only when the report has zero Errors |
| 8. **Verify** | Run `stainlex build` in a scratch directory, then the [parity check](output-parity.md) when an old SDK exists | Parity is the proof; the importer never claims "no breaking change" without it |

Unmapped items are **not** written into `stainlex.yml` as dead keys. They go to the report, and (proposal)
to a committed `.stainlex/migration-report.md` (or `.json`) so a reviewer sees them in the PR.

---

## 3. OpenAPI Generator and Kiota users

These users have little to port beyond the spec, so the importer is mostly detection plus a starter config.

| Source | Files | Maps | Cannot map |
|---|---|---|---|
| **OpenAPI Generator** | `openapitools.json` (CLI version, optional `generators` map with generator name, output, `additionalProperties`; the CLI README says to commit it), per-run config YAML, `.openapi-generator-ignore`, `.openapi-generator/` metadata in output, custom templates | `generators.*.generatorName` (`typescript-*`, `python`, `go`) → `targets.*`; `output` → workspace `output_path`; `additionalProperties.npmName` / `packageName` → `targets.*.package_name`; `.openapi-generator-ignore` lines → `targets.*.keep_files` | Custom Mustache templates (no template layer; Error naming each), the 50+ other generators (Note), `x-enum-varnames` honoured only through stainlex's own enum naming (UNCONFIRMED) |
| **Kiota** | `kiota-lock.json` in the client output folder (named on Microsoft's "using" page; that it records the generation settings is UNCONFIRMED), optional workspace folder (UNCONFIRMED layout) | Language → target; client class name → `client_settings.default_client_name`; namespace / package → `package_name`; include / exclude path patterns → `unspecified_endpoints` or method `skip` | Kiota's request-builder surface is unlike Stainless's resource surface; the report says every call site changes |

Both have no custom-code baseline to adopt: their generated code is usually committed without a separate
generated branch, so the user's first stainlex build is a new SDK, not an adoption. The report says so.

---

## 4. Shared hard problems

| Problem | Seen in | Proposal |
|---|---|---|
| Spec owned by someone else | All | Never edit; aliases and transforms only |
| Overlays | Fern, Speakeasy, Mintlify | Translate to `openapi.transforms`, or add native Overlay 1.0 input (M19 decision; native input is simpler for the user and portable) |
| Multiple specs in one SDK | Fern (Enterprise), Speakeasy (merged inputs) | Error today; M19 decides whether `stainlex.yml` grows multi-spec |
| Registry-hosted specs | Speakeasy | Error with an export instruction |
| Non-Stainless repo history | Fern, Speakeasy | New adoption adapters: Fern's last `[fern-generated]` commit, Speakeasy's `pristine_commit_hash` |
| Surface drift | All non-Stainless | Report every changed export; never promise zero diff |
| Hosted-only features | All | One Note each, plus the self-hosted replacement where one exists |

---

## 5. Recommendations (mine, for the maintainer)

1. **Build the Stainless path first and keep it lossless.** Reading `stainless.yml` and writing `stainlex.yml`
   should be a byte-level key copy plus additions, so `stainlex.yml` → `stainless.yml` stays possible (the
   way back D166 counts on).
2. **Make deletion confirmed, not silent, and history-preserving.** Dry run by default, `git mv` on write, one
   prompt (or `--yes`), refuse on a dirty tree, and only after zero Errors. Keep reading `stainless.yml` when
   no `stainlex.yml` exists, so a first-time migrator needs no flag.
3. **Never rewrite a user's spec by default.** Read `x-stainless-*` for ever, follow Speakeasy's lead with an
   alias table for `x-fern-*` and `x-speakeasy-*` (built into the importer, or exposed as a config key), and
   make any rename an explicit, separate opt-in.
4. **Keep generated SDK file names.** `.stats.yml`, `publish-npm.yml`, `publish-pypi.yml`, `X-Stainless-*`
   headers: renaming them breaks trusted publishing or wire behaviour for no user benefit. D166's "every
   Stainless file moves" should be scoped to config-repo files.
5. **One pipeline, many adapters.** A shared detect → read → convert → report → plan → write pipeline with a
   small adapter per source keeps each new importer cheap; ship Fern and Speakeasy config importers before
   their repo-adoption adapters, because the config is where users get stuck.
6. **Leave docs conversion to F45.** For Mintlify and ReadMe the high-value step is snippets into their
   existing docs ([F36](../02-spec/f36-code-samples.md)), not a docs converter.
7. **Publish the mapping tables.** The per-source tables double as the public "moving from X" pages: a
   rehearsable, open answer to Fern's "our engineers will do it".
