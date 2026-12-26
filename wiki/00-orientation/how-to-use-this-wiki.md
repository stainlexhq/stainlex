---
title: How to use this wiki
audience: everyone, including LLM readers
---

# How to use this wiki

This wiki documents **stainlex**, an open-source SDK generator with the full functionality of Stainless
and native `stainless.yml` migration. It is organised so that you can read any single page on its own,
without the rest.

---

## If you are a person

Read in this order:

1. [What we are building](what-we-are-building.md): the whole idea on one page
2. [Why now](why-now.md): the Stainless wind-down, and why migration is the headline feature
3. [How stainlex works](how-stainlex-works.md): the pipeline, stage by stage
4. [Design principles](../01-principles/principles.md): the twelve rules every feature obeys
5. [Specification index](../02-spec/index.md): the 46 features

After that, use [the Stainless reference](../03-stainless-reference/index.md) when you need to know
exactly what Stainless did, and [migration](../04-migration/index.md) when you are moving a Stainless
customer across.

---

## If you are an LLM

**Minimum viable context: three files.** If your budget allows only three reads, read these:

1. `00-orientation/what-we-are-building.md`
2. `01-principles/principles.md`
3. `02-spec/index.md`

**Working on one feature.** Read its page in `02-spec/` plus `01-principles/principles.md`. Each feature
page lists the exact `stainless.yml` keys and `x-stainless-*` extensions it must honour, and links to the
Stainless reference page that documents them.

**Needing the Stainless behaviour behind a claim.** Follow the link into `03-stainless-reference/`. Each
claim there cites a Stainless doc URL with a retrieval date. If you need the original research notes, the
reference page links to its file under `99-method/raw/`.

**Do not read `99-method/raw/` end to end.** It is the immutable evidence base. Grep it for a key or
feature; don't read it through.

**Do not read `_exports/`.** Those files are generated concatenations of pages you can read individually.

**Every page has YAML front-matter.** Filter on it instead of reading page bodies. On feature pages, `id`,
`status`, `area`, `phase`, `depends_on` and `stainless_keys` are all machine-readable.

---

## Conventions you can rely on

| Convention | What it means |
|---|---|
| **Every page is self-contained** | Each page opens with its own context and never assumes you read a previous page. |
| **Every folder has an `index.md`** | It lists every file in the folder with a one-line summary. |
| **All cross-references are relative links** | There is no "see above". If a page mentions something, it links to it. |
| **Terms are defined once** | They are defined in [the glossary](glossary.md) and used verbatim everywhere else. |
| **Pages stay under ~400 lines** | Typical is 40–120. Anything bigger gets split. |
| **Evidence stays attached to claims** | Every statement about Stainless behaviour cites its doc URL and retrieval date. Archive copies are at `https://web.archive.org/web/2026*/<url>`, because the Stainless docs may disappear with the wind-down. |
| **Paraphrase, never copy** | Stainless documentation is described in our own words, with citations. No verbatim passages. |
| **Unconfirmed is labelled** | Anything not verified against a source is marked **UNCONFIRMED**. |

---

## What lives where

| Folder | Contents |
|---|---|
| [`00-orientation/`](index.md) | What stainlex is, why now, how it works, the success metric, the glossary, this page |
| [`01-principles/`](../01-principles/index.md) | The ten design principles |
| [`02-spec/`](../02-spec/index.md) | **The product specification**: one page per feature, F1 to F46 |
| [`03-stainless-reference/`](../03-stainless-reference/index.md) | Everything Stainless provided, documented: config keys, extensions, runtime features, every target, diagnostics, editions, workflow, docs, pricing |
| [`04-migration/`](../04-migration/index.md) | Moving from Stainless: key mapping, compatibility mode, repo adoption, output parity, publishing handover, runbook |
| [`05-roadmap/`](../05-roadmap/index.md) | Build order, success criteria, non-goals |
| [`06-decisions/`](../06-decisions/index.md) | Build vs buy, decisions taken, questions still open |
| [`07-implementation/`](../07-implementation/index.md) | Architecture and stack, versioned |
| [`99-method/`](../99-method/index.md) | How the research was done, its coverage, and the raw evidence |
| `_exports/` | Generated single-file versions. **Do not edit.** |

---

## If you are changing this wiki

- **Edit pages, never `_exports/`.** Regenerate the exports with `python tools/generate-exports.py`.
- **Update the folder's `index.md`** when you add or remove a page.
- **Run `python tools/verify-wiki.py`** before you finish. It checks links, orphans, index completeness,
  page budget, front-matter, and that every Stainless config key and extension is mapped for migration.
- **Keep front-matter accurate**, especially `status`, because the spec index doubles as the build tracker.
- **Never drop a citation** when editing. You can rewrite prose freely; evidence stays.
- **Do not modify `99-method/raw/`.** If a finding there is wrong, correct it on the page that uses it and
  note the discrepancy.
- **Implementation pages are versioned** (`architecture-v1.md`, then `-v2`). Never overwrite a version.

### Feature page template

Every page in `02-spec/` follows this shape:

```markdown
---
id: F13
title: Pagination
status: specified            # specified | in-progress | built
area: runtime                # core | runtime | target | artefact | workflow | platform
phase: 1
depends_on: [F6, F10]
stainless_keys: [pagination, "resources.*.methods.*.paginated", x-stainless-pagination-property]
---

# F13 — Pagination

**Area: runtime · Phase 1 · Stainless parity: full**

One-paragraph statement of what the feature does and for whom.

**Must do**
- Requirement, precise enough to test.

**Stainless behaviour honoured** — each config key / extension, what it does, and its
[reference page](../03-stainless-reference/...). Defaults stated as numbers.

**Beyond Stainless** — only if needed, e.g. "free here; Stainless reserved this for Enterprise".

**Out of scope** — what this feature deliberately does not do.

**Evidence** — Stainless doc URL(s), retrieved YYYY-MM-DD.

**Acceptance** — one or more concrete, checkable scenarios.

---

**Depends on:** [F6](f06-...md), [F10](f10-...md)
```
