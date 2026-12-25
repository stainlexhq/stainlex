---
title: Decision log — phase 3, M19 (stainlex.yml, Stainless-file migration and importers)
count: 10
date: 2026-12-24
---

# Decision log — phase 3, M19

These are the decisions for milestone M19 of **stainlex**, the open-source SDK generator with the full functionality
of Stainless: `stainlex.yml` as the one config, the Stainless-file migration and the importer framework
([M19 design](../07-implementation/phase-3/m19-stainlex-config-design-v1.md)). They implement
[D166](decision-log-phase-3-v2.md) and continue the numbering reserved for M19 (D180–D189). The maintainer delegated
the night's decisions; each was ruled by the delegated rule set (scalable and long-term, Stainless parity first,
convert once, one generic seam, reuse, the standard ecosystem tool, least brain work), then argued in a challenge
round (outcome at the end). Each entry is the **final** ruling, **pending the maintainer's review**, and says what it
costs if wrong.

### D180 — Working-tree discovery reads only `stainlex.yml` (supersedes R18 and compatibility mode §7)

Discovery finds `--config`, then `.stainlex/workspace.json`'s pointer, then `stainlex.yml`. Stainless config or
workspace files alone are Fatal `Migration/NotMigrated`, whose fix names `stainlex init` and the escape hatch
`--config stainless.yml` (the action: `config_path`). Beside `stainlex.yml` they are Error
`Migration/LeftoverStainlessFile` and never read. An explicit pointer reads any file name (same format), but one
naming a Stainless file name raises `Migration/NotMigrated` at Warning, so the escape is never silent. A past revision
(a `diff` or `preview` base) still reads the Stainless names. Several `*.stainless.yml` become `<name>.stainlex.yml`,
reached by pointer. `.stainlex/.gitignore` keeps runtime state out of git and `workspace.json` in it.

**Why.** D166: stainlex relies only on `stainlex.yml`; a deprecation window is a shim; a build must not delete files.

**Cost if wrong.** Medium. 0.3.0 users hit one Fatal with a one-command fix and a no-code escape.

### D181 — Superset rule and key registration

Stainless keys keep name and meaning, including the Stainless-named keys (`readme.include_stainless_attribution`,
`client_settings.omit_stainless_headers`, `openapi.code_samples.stainless`, `…mcp_server.host.stainless`), with no
neutral alias. Stainlex-only keys sit beside the Stainless keys of the same concern, declared in F-page
`stainlex_keys` front-matter and a per-feature `IStainlexKeySet` whose schema fragments compose onto the unchanged
Stainless schema. A stainlex key equal to a Stainless key fails the generator and `verify-wiki.py`. No namespace
block, no format-version key.

**Why.** One place per concern; the Stainless schema stays reconciled against Stainless's capture (D16).

**Cost if wrong.** Low. Moving keys under a block is a mechanical rewrite through the same registry.

### D182 — One schema URL, versioned copies, SchemaStore and the modeline

The schema is published at `https://stainlex.dev/schema/stainlex.json` (unversioned; it never closes), with an
immutable copy per release at `/schema/<version>/stainlex.json` listed in SchemaStore's `versions` map. It is shipped
in the npm package and printed by `stainlex schema`. The import and `init` write the unversioned
`# yaml-language-server: $schema=<url>` as line 1. `edition` keeps its Stainless meaning; M19 adds and writes none.

**Why.** Editors find the schema with no setup; pinned users can match completion to their CLI; no upgrade rewrites
the modeline.

**Cost if wrong.** Low.

### D183 — `stainlex init` sets up; `migrate` previews and `migrate --write` applies

`init` detects the source (none: the spec bootstrap; Stainless, Fern, Speakeasy, Mintlify) and imports. `stainlex
migrate` previews the same plan, and `migrate --write` applies it through the same pipeline, as 0.3.0 published;
`--check-export` is unchanged. `migrate --from <source>` previews a foreign source even after setup.

**Why.** One command for "set stainlex up here" (Fern's `fern init --<source>`); the published `migrate --write` and
Biome's `migrate … --write` keep the verb a migrating user tries, without a second break.

**Cost if wrong.** Low. Two documented entrances to one pipeline.

### D184 — Moves and deletions are automatic on a clean tracked tree

The import applies without a prompt when every file it moves, deletes or overwrites is git-tracked and unmodified;
otherwise it refuses (exit `2`) unless `--force`. `--force` first backs up every touched file to
`.stainlex/backup/<path>`, then uses `git mv` / `git rm` for tracked files and plain renames and deletes otherwise,
including outside git. Sources are retired only with zero Errors; the printed undo is proven by a test; `init` never
commits; nothing outside the repository changes.

**Amended 2026-12-25 (user ruling N1):** the flag is named `--allow-dirty`, not `--force`. Its behaviour is unchanged.

**Why.** cargo `fix` and Tailwind's upgrade tool use the same clean-tree guard; git holds every byte.

**Cost if wrong.** Low.

### D185 — Config-repo files move; SDK-repo files keep their names

`stainless.yml`, `*.stainless.yml`, `.stainless/workspace.json`, `stainless/workspace.json` and
`stainless-workspace.json` move to `stainlex.yml` / `.stainlex/workspace.json`. The workspace file keeps the
`stainless_config` key and drops `project`. Workflows, secrets and the GitHub App are checklist lines. `.stats.yml`,
generated workflows, release-please files and `X-Stainless-*` headers keep their names. No record file is committed.

**Why.** npm trusted publishers bind the exact workflow file name; others read `.stats.yml` and the headers; the
stainlex action has no published coordinate yet.

**Cost if wrong.** Medium. A wrong keep is a later rename; a wrong rename would break a release.

### D186 — `x-stainless-*` read for ever; stainlex's own extensions are `x-stainlex-*`

No alias spelling for the 29 Stainless extensions and no rename command. `x-fern-*` and `x-speakeasy-*` are converted
into config once by the importer and never read by `build`; `build` raises one `Import/ForeignAnnotationsUnread`
Note per foreign prefix it finds, pointing at `stainlex migrate --from <source>`.

**Why.** The superset rule applied to extensions; the spec is often not the user's to edit; the Note stops silent
drift in a parallel run.

**Cost if wrong.** Low.

### D187 — One `IConfigImporter` port, four adapters, `x-readme` through the bootstrap

The port has `detect` and `plan`; one shared pipeline detects, plans, merges non-Stainless imports with the spec
bootstrap guess, checks, guards and applies; shared translators handle overlays, ignore files and vendor annotations.
Four adapters: Stainless, Fern, Speakeasy, Mintlify. ReadMe keeps no local file, so its `x-readme` mapping runs as
annotation rules on every spec bootstrap. Foreign imports never delete their files; multi-API sources import one API
per run with `--api`; no interactive questions (Mintlify takes `--target`, TypeScript by default, with a Note).

**Why.** One generic seam; a source with no marker should need no flag.

**Cost if wrong.** Low.

### D188 — Every unmapped item is an `Import/*` finding

Each source item lands in one bucket (mapped, mapped with a transform, guessed, cannot map). Cannot-map items are
`Import/*` diagnostics (eleven codes) with location, fix and `detail`, printed and in `--format json`. Unmapped items
are never written as dead keys.

**Why.** P1 and P6.

**Cost if wrong.** Low.

### D189 — Idempotent import, the 0.3.0 path and the release order

Same inputs write the same bytes. A re-run never re-imports; a half-finished Stainless import finishes when the
derived `stainlex.yml` equals the one on disk, else Error. No record file: `adopt`'s rung 2 reads the pre-migration
bytes from git, which `git mv` keeps. The discovery change (task 1501) depends on `init` importing (1522, 1523), the
integration branch reaches `develop` only after 1530, and 0.4.0 (`feat!`) is cut as soon as it lands. The CLI result
schema moves 7 → 8 once for the `init` and `migrate` changes.

**Why.** Deterministic (P3), crash-recoverable, one command for every existing user, and no Fatal that names a
command which cannot fix it.

**Cost if wrong.** Low.

---

## Challenge round outcome

The challenger's page is `.superpowers/sdd/p3-plans-v2/m19-challenge.md` (2026-12-24): 5 UPHOLD, 5 REVISE, 0
REPLACE, 6 missing rulings, 5 plan defects. Every REVISE was accepted.

| D# | Original ruling | Challenge | Final ruling | Why |
|---|---|---|---|---|
| D180 | Fatal on Stainless files alone; explicit pointer reads any name silently | REVISE: name the `--config` escape in the Fatal; a pointer to a Stainless name warns | Accepted as proposed; conformance stages copies as `stainlex.yml` so it raises no Warning | Unpinned quickstart CI goes red on 0.4.0; the escape costs no code; a silent pointer contradicts D166 |
| D181 | Superset; `stainlex_keys` and key sets | UPHOLD; M5 asks to rule Stainless-named keys | Unchanged; Stainless-named keys keep their names, no alias (written into D181) | The superset rule |
| D182 | One unversioned URL | REVISE: add immutable per-release copies in SchemaStore `versions` | Accepted; modeline stays unversioned | Pinned users get matching completion; no per-release rewrite |
| D183 | `init` imports; `migrate --write` a usage error | REVISE: keep `migrate --write` as a working apply | Accepted; one pipeline, two entrances; plus `migrate --from` preview after setup (for M4) | Already published; Biome precedent; avoids a second break |
| D184 | Automatic on a clean tracked tree; else `--force` | UPHOLD; define `--force` outside git; prove the undo | Unchanged rule; `--force` backs up to `.stainlex/backup/` then plain renames outside git; undo proven by test; flag name left to the maintainer (`--force` or `--allow-dirty`) | Defect 2 and 3 |
| D185 | Config-repo files move; record committed | UPHOLD (names); record challenged under D189 | Record dropped; `.stainlex/.gitignore` added (M2) | Runtime state shares `.stainlex/` with the workspace file |
| D186 | Read `x-stainless-*` for ever; convert foreign once | UPHOLD; M4 asks for drift visibility | Adds `Import/ForeignAnnotationsUnread` Note in `build` | P1: a parallel run must not drift silently |
| D187 | Five adapters incl. ReadMe (`--from readme`) | REVISE: drop the ReadMe adapter; `x-readme` rules on the bootstrap | Accepted; Mintlify target default ruled (M3) | No marker should mean no flag |
| D188 | Ten `Import/*` codes, kept in the record | UPHOLD | Eleven codes (with the drift Note); findings on stdout and JSON | Record dropped |
| D189 | Committed `.stainlex/migration.json`; `adopt` reads it | REVISE: drop the record; `adopt` reads git; release early | Accepted; plus task order 1501 after 1522/1523 and the merge gate; result schema v8 stated (M6) | Git already holds the bytes; the Fatal must never ship before `init` imports |

---

## Seam reconciliation applied (2026-12-25)

From the M8 v2 seam reconciliation (`.superpowers/sdd/p3-plans-v2/m8-challenge.md`, rows 5, 32 and 33, and its M19
edit list). No ruling D180–D189 changes.
- Task 1506 depends only on 1507: no M8 task edits `extension-scan.service.ts`. 707's catalogue constants merge
  first only if 1506 touches them.
- M8 704 and 705 type the existing config keys and merge first; M19 1503–1504 rebase on them.
- M10's two requests (a `-cli` repository default, `jsonl` in the method `cli.format` choice) are withdrawn from
  M19; M8 707 and 705 own them.
- M9 task 766 moved here: `x-speakeasy-mcp` and `x-fern-mcp-*` rows sit in tasks 1520 and 1518. M10's importer rows
  (Speakeasy `gen.yaml` `cli:`, Fern's CLI binary name) sit in tasks 1519 and 1517.
- Foreign example annotations follow D186: `x-fern-examples` → `readme.example_requests`, no alias table. Whether a
  hand-written `x-codeSamples` feeds generated snippets is left to the maintainer; until then it is
  `Import/PartialMapping`.
