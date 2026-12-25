---
title: M19 stainlex.yml design (v1) — the config file, Stainless-file migration and the importer framework
version: 1
status: proposed 2026-12-24; decisions D180–D189 ruled overnight by the delegated rule set and revised after the challenge round (decision log, "Challenge round outcome"), pending the maintainer's morning review
milestone: M19
---

# M19 stainlex.yml design

> **Note (2026-12-25, user ruling N1):** the override flag of `init` and `migrate --write` is `--allow-dirty`; these pages first called it `--force`.

This page describes milestone M19 of **stainlex**, the open-source SDK generator with the full functionality of
Stainless. M19 makes `stainlex.yml` the one config stainlex relies on, as the maintainer ruled in
[D166](../../06-decisions/decision-log-phase-3-v2.md). Setup reads `stainless.yml` once and writes `stainlex.yml`;
`stainless.yml` is then deleted and the other Stainless config-repo files move to their stainlex equivalents. The
same setup command imports a Fern, Speakeasy or Mintlify project into `stainlex.yml`, through one importer port with
one adapter per source; a spec carrying ReadMe's `x-readme` is mapped by the spec bootstrap itself.

The pages:
- this one: §0–§4 (decisions, today's code, the file, the setup commands, the importer framework);
- the [appendix](m19-stainlex-config-design-appendix-v1.md): §5–§9 (the Stainless file plan, the other sources and
  what cannot map, spec extensions, competitor comparison, migration paths);
- [appendix 2](m19-stainlex-config-design-appendix-2-v1.md): §10–§15 (least-brain-work check, M18 obligations,
  evidence and U-rows, acceptance and proof, risks, names to confirm).

Tasks are on the [M19 plan](m19-stainlex-config-plan-v1.md) and [tasks 2](m19-stainlex-config-plan-tasks-2-v1.md).
The decisions are recorded as D180–D189 on the
[decision log — phase 3, M19](../../06-decisions/decision-log-phase-3-m19-v1.md).

The design argues from `docs/p3-plans-v2` at `fa15b4b1`, read on 2026-12-24, and from the migration maps
[from Stainless](../../04-migration/from-stainless-files-v1.md), [from Fern](../../04-migration/from-fern-v1.md),
[from Speakeasy](../../04-migration/from-speakeasy-v1.md),
[from Mintlify and ReadMe](../../04-migration/from-mintlify-readme-v1.md) and the
[importers overview](../../04-migration/migration-importers-overview-v1.md). Paths are relative to the repository
root.

---

## 0. Decisions

The user delegated every decision for the night. Each row is ruled by the delegated rule set: the scalable,
long-term option; Stainless parity first; convert once, never a permanent shim; one generic seam over per-case code;
reuse existing packages; the standard ecosystem tool; least brain work (P11). The maintainer may overturn any row;
the sections and tasks a row changes are named.

| # | Question | Options | Ruling | Why | Cost if wrong |
|---|---|---|---|---|---|
| D180 | File name and discovery (§2.2) | (a) discovery finds only `stainlex.yml` and `.stainlex/workspace.json`; Stainless files alone are Fatal `Migration/NotMigrated` naming `stainlex init`; (b) keep reading `stainless.yml` with a Warning for a deprecation window; (c) build auto-migrates on first run | **(a)**, plus: `stainlex.yml` beside a Stainless file is Error `Migration/LeftoverStainlessFile`; an explicit `--config` or workspace pointer reads any file name, but one naming a Stainless catalogue name raises `Migration/NotMigrated` at **Warning**; the Fatal's fix names that escape (`--config stainless.yml`, the action's `config_path`); a historical revision (a `diff` or `preview` base) still reads the Stainless names. Revised in the challenge round | D166 says stainlex relies only on `stainlex.yml`; (b) is a shim with a removal task; (c) makes `build` delete files. The content is the same format, so an explicit pointer and a pre-migration revision need no conversion | Medium. 0.3.0 users get one Fatal with a one-command fix on upgrade; (b) can be added as one discovery branch |
| D181 | Superset rule and how a feature registers keys (§2.1, §2.6) | (a) Stainless keys verbatim; stainlex-only keys sit beside the Stainless keys of the same concern, declared in `stainlex_keys` front-matter and a per-feature key set whose schema fragments compose onto the Stainless schema; (b) stainlex-only keys under one `stainlex:` block; (c) features edit the Stainless schema files | **(a)**; a stainlex key equal to a Stainless key fails the generator; no file-format version key; Stainless-named keys (`readme.include_stainless_attribution`, `client_settings.omit_stainless_headers`, `openapi.code_samples.stainless`, `…mcp_server.host.stainless`) keep their names with no neutral alias | (b) adds a concept and splits a concern across two places; (c) mixes stainlex keys into the schema reconciled against Stainless's capture (D16). (a) keeps provenance in the ownership table, so a way back is computable | Low. Moving keys under a block later is a mechanical rewrite done by the same registry |
| D182 | Schema URL, edition and `$schema` (§2.4, §2.5) | (a) one unversioned URL `https://stainlex.dev/schema/stainlex.json`, the same file shipped in the npm package, a SchemaStore catalog entry for `stainlex.yml` and `*.stainlex.yml`, and the YAML language-server comment as line 1; (b) versioned URLs per release; (c) no published URL, `stainlex schema` only | **(a)**, plus an immutable copy per release at `/schema/<version>/stainlex.json`, listed in SchemaStore's `versions` map (challenge round); the modeline stays unversioned. `edition` keeps its Stainless meaning and values; no new edition in M19 | The schema tightens and never closes (`additionalProperties: true`), so one URL validates every config ever written; SchemaStore is the standard way editors find a schema with no setup; the comment is Stainless's own form | Low. A versioned path can be added beside the unversioned one |
| D183 | Which command imports (§3) | (a) `stainlex init` detects the source and imports, `--from` picks; `stainlex migrate` is the read-only preview of the same plan; (b) `stainlex migrate --write` imports, `init` only bootstraps; (c) both import | **(a)**, but `migrate --write` stays a working apply through the same pipeline (challenge round) | One command for the job "set stainlex up here", whatever the user had (Fern's `fern init --mintlify`); `migrate` previews and `migrate --write` applies, as published and as Biome's `migrate … --write` does, so no second break | Low. (b) is a rename of the entry point; the pipeline is the same |
| D184 | Deletion: automatic, confirmed or flagged (§3.3) | (a) automatic, no prompt, when every file it moves or deletes is git-tracked and unmodified; refused (exit `2`) otherwise unless `--allow-dirty`; (b) one confirmation prompt, `--yes` in CI; (c) dry run by default, `--write` to apply | **(a)**; source files go only when the import has zero Errors, by `git mv` / `git rm`, and the summary prints the undo command | Git already holds every byte, so undo is one command; a prompt or a second run is brain work with no safety gain on a clean tracked tree; the refusal covers the cases git cannot undo | Low. A prompt can be added in front of the apply step |
| D185 | `.stainless/` → `.stainlex/` and the other files (§5) | (a) config-repo files move (`stainless.yml`, `*.stainless.yml`, `.stainless/workspace.json`, `stainless-workspace.json`); SDK-repo files keep their names; workflows and secrets go to a checklist; (b) also rename SDK-repo files and rewrite workflows | **(a)**; the workspace file keeps the `stainless_config` key, drops `project`; no committed record (challenge round, D189); `.stainlex/.gitignore` keeps runtime state out of git (§2.3a) | npm and PyPI trusted publishers bind workflow file names, `.stats.yml` and `X-Stainless-*` headers are read by others; the stainlex action has no published `uses:` coordinate yet; one key name everywhere beats an alias | Medium. A wrong keep is a later rename; a wrong rename breaks a release |
| D186 | Spec extensions (§7) | (a) `x-stainless-*` read for ever as the one spelling of Stainless extensions; stainlex-only extensions are `x-stainlex-*`; foreign `x-fern-*` / `x-speakeasy-*` converted once by the importer; (b) also accept `x-stainlex-*` aliases of the 29 Stainless ones; (c) offer a rename command | **(a)**, plus one Note per unread foreign prefix found in the spec after import, naming the count and `stainlex migrate --from <source>` (challenge round) | The superset rule for keys applied to extensions: Stainless names keep their spelling. The spec is often not the user's to edit. Two spellings double the docs and need a conflict rule. The Note keeps a parallel run from drifting silently (P1) | Low. An alias normaliser is additive |
| D187 | Importer port shape (§4) | (a) one `IConfigImporter` port (`detect`, `plan`), one adapter per source, one shared pipeline and shared translators; (b) one command per source; (c) one monolithic converter | **(a)**; four adapters: Stainless, Fern, Speakeasy, Mintlify. ReadMe has no local marker, so its `x-readme` mapping is annotation rules the spec bootstrap runs (challenge round) | One generic seam; a new source is one adapter file and one registration line | Low |
| D188 | What cannot map, and how it is reported (§6) | (a) every source item lands in one bucket (mapped, mapped with transform, guessed, cannot map); each cannot-map item is an `Import/*` diagnostic with location, fix and `detail`, printed and in `--format json`; (b) a separate report file only; (c) unmapped keys copied into `stainlex.yml` as dead keys | **(a)** | P1 and P6: nothing is silently dropped; the record puts the gaps in the migration PR; dead keys would trip `Config/UndocumentedKey` for ever | Low |
| D189 | Idempotence and the 0.3.0 path (§4.5, §9) | (a) same inputs write the same bytes; a re-run never re-imports; a half-finished Stainless import resumes when `stainlex.yml` equals what the import derives; 0.3.0 users get `Migration/NotMigrated` naming `stainlex init`, shipped as a `feat!` minor release as soon as `init` imports; (b) a silent auto-repair | **(a)**, with no committed record: `adopt` reads the pre-migration bytes from git, which `git mv` keeps (challenge round); 1501's Fatal cannot ship before `init` imports (task order) | Deterministic (P3), recoverable from a crash, and one command for every existing user | Low |

---

## 1. What exists today

Read on `fa15b4b1`:

| Area | Today | File |
|---|---|---|
| Config names | `stainlex.yml`, `stainless.yml`, `*.stainless.yml`, read identically; any two together are Fatal `Migration/AmbiguousConfigFile` (ruling R18) | `packages/config/src/services/workspace-discovery.service.ts:26-27`, `:155-167` |
| Discovery steps | `--config`, the workspace file's `stainless_config`, then the current directory | `packages/config/src/enums/config-discovery-step.enum.ts` |
| Workspace names | `.stainlex/workspace.json`, `.stainless/workspace.json`, `stainless-workspace.json`, in that order | `packages/config/src/constants/workspace-file-names.constant.ts` |
| Workspace writer | `stainlex workspace init` and `stainlex init` write `.stainless/workspace.json` | `packages/config/src/services/workspace-file-writer.service.ts:85` |
| `init` | Writes `stainlex.yml`, or `stainlex.init.yml` beside an existing config | `packages/core/src/constants/init-file-names.constant.ts` |
| `migrate` | Read-only report; `--write` renames `targets.node`; the `$schema` comment rewrite deferred "until stainlex's schema location is decided" | `apps/cli/src/services/migrate-command.service.ts`, `packages/migrate/src/services/migration-rewrite.service.ts:17` |
| Key ownership | Generated from F-page `stainless_keys` front-matter; `--check` in the harness | `tools/generate-key-ownership.mjs`, `packages/config/src/constants/key-ownership.constant.ts` |
| Schema | One hand-assembled JSON Schema, every object `additionalProperties: true`; printed by `stainlex schema` | `packages/config/src/schemas/stainless-config.schema.ts`, `apps/cli/src/services/command-registration.service.ts:111-128` |
| Extensions | Catalogue of 29 rows; unknown names under `x-stainless-` are scanned | `packages/sdk-model/src/constants/extension-catalogue.constant.ts`, `packages/sdk-model/src/services/extension-scan.service.ts:20` |
| Adoption pinning | Rung 2 compares the candidate config's MD5 with G0's `.stats.yml` `config_hash` | `packages/migrate/src/services/adoption-input-pinning.service.ts:116` |
| Published CLI | 0.3.0 (`version.txt`); reads all three config names | tag `v0.3.0` |

So the reading side already accepts `stainlex.yml`. M19 removes the Stainless names from working-tree discovery,
fixes the writer, adds the import, and settles the schema location the `$schema` rewrite has waited for.

---

## 2. The file

### 2.1 The superset rule

- `stainlex.yml` holds every Stainless key under its Stainless name with its Stainless meaning (P1, D166). A valid
  `stainless.yml` is a valid `stainlex.yml` byte for byte.
- Stainlex-only keys are added where their concern already lives, beside the Stainless keys of that concern. A new
  top-level section is allowed only when no Stainless section covers the concern. No `stainlex:` namespace block.
- The key-ownership table records each key's origin (`stainless` or `stainlex`), so "which keys would a Stainless
  tool not know" is a table lookup. M19 builds no export back to `stainless.yml`; the table makes one computable.
- Unknown keys keep today's rule: `Config/UndocumentedKey`, Warning (compatibility mode §4).
- The file has no format-version key. The schema only tightens and never closes, so no reader ever needs to know
  which "version" of the file it holds.

### 2.2 Discovery

Working-tree discovery, first match wins:

| # | Rule | Result |
|---|---|---|
| 1 | `--config <path>` | That file, whatever its name |
| 2 | `.stainlex/workspace.json`, found by walking up; its `stainless_config` | That file, whatever its name |
| 3 | `stainlex.yml` in the current directory | That file |
| 4 | None of the above, and a Stainless config or workspace file is found (the catalogue in §5) | Fatal `Migration/NotMigrated` |
| 5 | Nothing | `ConfigFileNotFoundException`, whose message names `stainlex.yml` and `stainlex init` |

Then, on every run that found a config by rules 2 or 3: a Stainless config or workspace file still found by the
Stainless catalogue scan is Error `Migration/LeftoverStainlessFile`, naming each file and the fix. `stainlex.yml` is
the config; the leftover is never read.

Messages (P6, each says what to do next):
- `Migration/NotMigrated`: "`<dir>` has a Stainless config (`stainless.yml`) and no `stainlex.yml`." Fix: "Run
  `stainlex init` once: it writes `stainlex.yml` from it and retires the Stainless files. To keep building until then, pass `--config stainless.yml` (the action:
  `config_path`)." `detail` lists the files.
- `Migration/LeftoverStainlessFile`: "`stainless.yml` is still here, but `stainlex.yml` is the config and the
  Stainless file is ignored." Fix: "Run `stainlex init` to finish the migration, or move any change you still need
  into `stainlex.yml` and `git rm stainless.yml`."

**Historical revisions.** A build of a past revision (the base side of `diff`, a base `preview` build) sets
`IDiscoveryRequest.isHistoricalRevision`. Then rules 3–5 fall back to the pre-M19 names
(`stainless.yml`, the one `*.stainless.yml`, `.stainless/workspace.json`, `stainless-workspace.json`) with a
`ConfigDiscoveryStep.historicalStainlessConfig` step and no diagnostic. A revision before the migration commit is
Stainless-era by definition; the migration PR's own breaking-change check compares a Stainless-era base with a
stainlex head and must work.

**Per-project form.** A single `<name>.stainless.yml` becomes `stainlex.yml`. Several become
`<name>.stainlex.yml` each (Stainless needed a workspace file or `--config` for several, and so does stainlex).
Discovery does not search `*.stainlex.yml`; a run with none of rules 1–3 and some `*.stainlex.yml` present gets the
not-found message listing them and suggesting `--config`.

`lint --watch` keeps watching the Stainless names too (`listCandidatePaths`), so a user who finishes the migration
in another terminal sees the run recover.

### 2.3 Why the explicit pointer reads any name, and warns on a Stainless name

`--config stainless.yml`, the action's `config_path: stainless.yml` and a hand-written workspace pointer keep
working: the content format is identical (§2.1), the user named the file, and nothing is ambiguous. That makes the
pointer the escape hatch for an unpinned CI that meets the Fatal (ESLint's `ESLINT_USE_FLAT_CONFIG` pattern, at no
code cost). It is never silent: a pointer whose file name is in the Stainless catalogue (appendix §5.1) raises
`Migration/NotMigrated` at **Warning**, with the same fix. A pointer to any other name (`acme.stainlex.yml`) raises
nothing. The evidence fixtures (`test/parity/*`, the real-config acceptance) keep their Stainless names and their
specs accept the Warning; conformance stages its fixtures as `stainlex.yml` (task 1527).

The historical-revision fallback and the `lint --watch` candidates stay: the first reads only revisions before the
migration commit, which can hold nothing else; the second watches names and never reads them.

### 2.3a The `.stainlex/` folder

`.stainlex/` holds one committed file, `workspace.json`, and runtime state (`cache/`, `monitor-state.json`,
`monitor-report.html`, `adopt/`). `init`, `workspace init` and the import write `.stainlex/.gitignore` (`*`,
`!.gitignore`, `!workspace.json`) when it is absent, so state is never committed and the workspace file is never
ignored. The CI guides cache `.stainlex/cache` and `.stainlex/monitor-state.json`, never the whole folder, so a
cache restore cannot overwrite the workspace file (`docs/cli/guides/gitlab-ci.md:23` caches it all today).

### 2.4 Schema and `$schema`

- **The schema** is `stainlexConfigSchema`: the Stainless schema (`stainlessConfigSchema`, unchanged and still
  reconciled against Stainless's 2026-05-17 capture, D16) with every registered stainlex key's fragment composed in
  at its path (§2.6). It carries `$id: https://stainlex.dev/schema/stainlex.json` and `title: stainlex.yml`.
- **One URL, unversioned.** Every object stays `additionalProperties: true`, so an old config always validates
  against the newest schema and a new key never invalidates an old file.
- **Shipped three ways from one source:** `stainlex schema` prints it (as today); the CLI's npm package carries it
  as `schema/stainlex.json`, written by the build; the website serves the same bytes at the URL (website repo, task
  1531), plus an immutable copy per release at `https://stainlex.dev/schema/<version>/stainlex.json`.
- **Pinned users.** SchemaStore's multi-version form is "latest in `url`, every version in `versions`" (SchemaStore
  CONTRIBUTING, retrieved 2026-12-24). A user pinned to a CLI version may point the modeline at that version's copy,
  so completion never offers a key the pinned CLI reports as undocumented. The written modeline stays unversioned, so
  no upgrade rewrites it (Biome's per-release `$schema` bump is the brain work avoided).
- **Editors with no setup:** a SchemaStore catalog entry maps `stainlex.yml` and `*.stainlex.yml` to the URL. The
  VS Code YAML extension and JetBrains IDEs read the catalog by default. The entry is prepared by task 1505; opening
  the SchemaStore pull request is an outward-facing step for the maintainer.
- **The comment.** The Stainless import writes line 1 as
  `# yaml-language-server: $schema=https://stainlex.dev/schema/stainlex.json`, replacing a Stainless modeline
  (`app.stainless.com/config.schema.json` or `app.stainlessapi.com/config-internal.schema.json`, compatibility mode
  §2) or adding one when absent. This is the rewrite `migrate --write` deferred. `init`'s bootstrap writes the same
  line. The hosted-name guard holds: the new file names no Stainless host.

### 2.5 Editions

`edition` and `targets.*.edition` keep the Stainless meaning and values (F3, P9): absent means oldest, no cascade.
The import copies them; it never adds an explicit edition, because absent and oldest build the same output and the
migration diff should show only what changed. M19 adds no edition. A later stainlex-originated output change uses a
dated edition after the newest Stainless one, in the same registry (`edition-registry.constant.ts`).

### 2.6 How a feature registers its keys

A feature milestone (M9, M10, M11, M20 and later) adds stainlex-only keys without touching M19's discovery, import or
schema-composition code:

1. **Ownership.** The F-page front-matter gains `stainlex_keys: [...]` beside `stainless_keys`, in the same pattern
   syntax (`*` one map name, `[]` each item). `tools/generate-key-ownership.mjs` emits them into the same table with
   `origin: 'stainlex'`; `verify-wiki.py` holds each to one owner. A `stainlex_keys` pattern equal to any
   `stainless_keys` pattern fails both tools.
2. **Schema and honouring.** The feature adds `packages/config/src/constants/<feature>-stainlex-keys.constant.ts`
   exporting one `IStainlexKeySet` (`feature`, `keys: IStainlexKeyDefinition[]`, each `keyPattern`, `schema`
   fragment, `isHonoured`), and appends it to `stainlexKeySets` (one line).
3. **Composition.** `StainlexConfigSchemaService` inserts each fragment at its path; the honoured-key list is the
   Stainless list plus each key set's honoured keys. A harness check fails when a key set and its feature's
   `stainlex_keys` disagree, so the wiki and the code cannot drift (the rule that already holds `stainless_keys`).
4. **Typing and reading.** The feature adds its typed sub-interface and one optional property on
   `IStainlexConfig` (which extends `IStainlessConfig`). Targets never read it: the SDK-model seam M8 v2 defines
   carries the value (R56).

A key that is a Stainless key (a documented `stainless.yml` key a feature newly honours) keeps today's path:
`stainless_keys` front-matter, the Stainless schema file of its section, and the honoured list.

---

## 3. The setup commands

### 3.1 `stainlex init` — the one setup command

`stainlex init [--from <source>] [--api <name>] [--target <t>]... [--org <name>] [--allow-dirty]`

1. **Detect.** Every registered importer looks for its markers from the current directory (§4.2). None found: the
   F9 spec bootstrap, which also runs the `x-readme` annotation rules when the spec carries `x-readme` (§4.2). One
   found: that importer. Several: Fatal `Import/AmbiguousSource` listing each with its markers, fix "pass
   `--from <source>`" (P6: never pick silently).
2. **Plan, check, apply** (§4.3). The plan is applied only when the working tree is safe (§3.3).
3. **Lint.** The full diagnostic pass runs over the written config, as `init` does today.
4. **Print** the import report (§6), the applied file changes, the checklist of steps outside the repository, and
   the undo command. `--format json` prints the `init` result document with an `import` member.

`--target` and `--org` keep their F9 meaning and also feed an import whose source names no targets (Mintlify:
TypeScript by default, as `init` today, with one `Import/Guessed` Note naming the default and `--target`; ruled
rather than an interactive question or an empty `targets: {}` that cannot build). `--api` picks one API when the
source holds several. `--allow-dirty` is §3.3's override. With `stainlex.yml` present and no source left, `init` keeps its
published behaviour (`stainlex.init.yml` beside it).

**Note (2026-12-25, R40, binding; amends §3.1 and §4.5).** With `stainlex.yml` present and no import source left, `init`
changes nothing, says that the project is already set up, names the next command and exits 0. It no longer writes
`stainlex.init.yml`. An explicit `--from`, or a source that is still present, keeps the refusal to overwrite.

### 3.2 `stainlex migrate` — the preview, and `--write` to apply

`stainlex migrate [--from <source>] [--write] [--allow-dirty] [--out <dir>] [--check-export ...]` builds the same plan as
`init` through the same `ImportPipelineService`. Without `--write` it writes nothing and prints the report with two
new sections: **Files** (each write, move and delete) and **Outside the repository** (the checklist); it exits `1`
on any Error, so CI can gate a planned migration. With `--write` it applies exactly as `init` does (same guard, same
output). Two entrances, one pipeline: `init` for "set stainlex up here", `migrate --write` for "move from X", as
0.3.0 published (`docs/cli/commands/migrate.md:25-27`) and as Biome's `migrate … --write` does. The help text of
each says they are the same. `--check-export` and `--out` are unchanged. With no source found, `migrate` prints
"Nothing to migrate: `stainlex.yml` is the config" and exits `0`. With `stainlex.yml` present and a foreign source
still detectable, `migrate --from <source>` previews what that source's annotations would map to (the re-import path
for a parallel run, §7); it never writes over `stainlex.yml`.

### 3.3 The safety rule for moving and deleting

- **Applied without asking** when every file the plan moves, deletes or overwrites is tracked by git and unmodified
  (`git status --porcelain` on those paths is empty). Git holds every byte, so the undo is one printed command.
  The command is chosen by task 1509 and proven by a test that runs it and compares the tree byte for byte with the
  tree before the import; after commit the undo is `git revert`.
- **Refused** (exit `2`, `ImportWorkingTreeUnsafeException`) when a touched file is modified, staged with changes,
  or untracked, or the directory is not in a git work tree. The message names each file and says "commit or stash
  them first", or "pass `--allow-dirty`".
- **`--allow-dirty`** (the cargo `--allow-dirty` / Tailwind `--force` pattern) first copies the current bytes of every
  file the plan moves, deletes or overwrites into `.stainlex/backup/<path>` (ignored by `.stainlex/.gitignore`,
  never searched by discovery). Then it moves and removes with `git mv` / `git rm` for tracked files and plain file
  renames and deletes otherwise, including outside a git work tree. The printed undo is "copy `.stainlex/backup/`
  back and delete the written files", listed file by file.
- **Source files are retired only with zero Errors** in the import's findings. With Errors, `stainlex.yml` is still
  written when it loads, the sources stay, and the run exits `1` naming what to fix; a re-run finishes (§4.5).
- **Moves use `git mv`**, so `git log --follow stainlex.yml` reaches the old file's history.
- **Nothing outside the repository changes**: secrets, the GitHub App, branch protection, registry trust and
  workflow edits are checklist lines with the file and line to change.
- `init` never commits. The user reviews the diff and commits it, so the migration is one reviewable PR. The
  findings are printed (and in `--format json`) for the PR body; no report file is written unless `migrate --out`.

---

## 4. The importer framework

### 4.1 The port

`packages/migrate/src/ports/config-importer.port.ts`:

- `IConfigImporter`
  - `source: ImportSource` — `stainless`, `fern`, `speakeasy`, `mintlify`.
  - `detect(request: IImportDetectRequest): IImportSourceMatch | null` — synchronous file checks only.
  - `plan(match: IImportSourceMatch, context: IImportContext, collector: DiagnosticCollector): Promise<IImportPlan>`
    — reads the source, converts, raises `Import/*` diagnostics; writes nothing.
- `IImportSourceMatch`: `source`, `rootDirectory`, `markerPaths`, `specPaths`, `apiNames` (more than one means
  `--api` is needed).
- `IImportContext`: `startDirectory`, `apiName`, `targets`, `org`, `specOverrides`, `isForced`.
- `IImportPlan`: `configPath`, `configText` (the whole `stainlex.yml`, or `null` when it is unchanged),
  `workspaceFile` and `workspaceFilePath` (or `null`), `fileChanges: IImportFileChange[]`,
  `checklist: IImportChecklistItem[]`.
- `IImportFileChange`: `kind: ImportFileChangeKind` (`write`, `move`, `remove`), `path`, `destination`, `text`.
- `IImportChecklistItem`: `location` (a file and line, or a named setting), `action`.

Adapters are `services/<source>.config-importer.ts` (code conventions §1 suffix rule), registered in
`migrate.module.ts` in one `configImporters` list.

### 4.2 The pipeline

`ImportPipelineService` (migrate), called by core's `init` and `migrate`:

1. **Detect** with every adapter; apply `--from`; refuse ambiguity (§3.1).
2. **Plan** with the adapter.
3. **Merge** (non-Stainless sources only): `ImportedConfigMergeService` overlays the adapter's mapped keys on the F9 (2026-12-25: adapters return `configText`, so the pipeline, task 1522, parses it and merges it over the guess.)
   bootstrap guess for the same spec, so resources, models and auth the source never named are still filled. Each
   key the guess supplied is listed once as `Import/Guessed` (Note). The Stainless import never merges: it is a
   lossless copy.
4. **Check** the planned config loads and validates through the existing loader; a plan that does not load is a
   stainlex bug (`InitConfigInvalidException`, as `init` today).
5. **Invariant:** discovery from the start directory must find the planned config; if it would not (a config in a
   subfolder such as the `stainless/` folder seen in the tiger-data pin), the plan adds or repoints
   `.stainlex/workspace.json`.
6. **Guard and apply** (§3.3) through `WorkingTreeGuardService` and `ImportPlanApplyService`: write new files
   atomically (and `.stainlex/.gitignore` when absent, §2.3a), then `git mv`, then `git rm`.

No record file is committed (challenge round, D189): resume compares derived bytes (§4.5) and `adopt` reads the
pre-migration bytes from git (§4.6).

Shared translators, used by more than one adapter:
- `OverlayTransformService`: OpenAPI Overlay 1.0 actions to `openapi.transforms` (`update` → `merge`, `remove` →
  `remove`), each with a `reason` naming the file and action index; an action whose target or value cannot be
  expressed is Error `Import/UntranslatableOverlay`.
- `IgnoreFileService`: `.fernignore` and `.genignore` lines to `targets.<t>.keep_files`; a glob line is expanded
  against the files present, else `Import/PartialMapping`.
- `SpecAnnotationConversionService`: a table-driven engine that walks the spec once and turns vendor annotations
  (`x-fern-*`, `x-speakeasy-*`, `x-readme`) into config (resource tree, pagination schemes, client options,
  retries, skips, code-sample settings), through `IAnnotationRule` rows. The Fern and Speakeasy adapters supply
  theirs; the `x-readme` rows run on every spec bootstrap, so a ReadMe user needs no flag. The spec is never edited.

### 4.3 Writing YAML

The Stainless import edits text (`YamlEditService`, which keeps comments, order and line endings): the modeline line
and the `targets.node` rename. Other imports render a new document through the bootstrap's `InitYamlEmitterService`
in the shared field order, so output is byte-stable (P3).

### 4.4 Foreign sources keep their files

Fern, Speakeasy and Mintlify imports never delete or move source files. Their folders also drive the competitor's
docs or other SDKs during a parallel run, and stainlex never reads them again, so leaving them costs nothing. The
report lists them under "can be removed once you stop using <source>".

### 4.5 Idempotence

- Same inputs, same bytes: no clock, randomness or network (P3).
- A re-run with `stainlex.yml` present never re-imports: with no source left, `init` takes its published
  `stainlex.init.yml` path; with a Stainless source left, the Stainless importer derives `stainlex.yml` again and
  compares bytes. **Equal:** the earlier run stopped before retiring the sources (a crash, or Errors since fixed);
  it finishes. **Different:** Error `Migration/LeftoverStainlessFile`, nothing written.
- A foreign source with `stainlex.yml` present is ignored by `init`'s detection (its files are kept on purpose,
  §4.4); `migrate --from <source>` can still preview it (§3.2).

### 4.6 Adoption after migration

`adopt`'s rung 2 compares the candidate config's MD5 with G0's `config_hash`. After `init` the bytes differ (the
modeline, perhaps the `targets.node` rename). Rung 2 then takes the pre-migration bytes from git, which `git mv`
was chosen to keep: before the migration is committed, `git show HEAD:<source path>` of the file the Stainless
importer would derive the candidate from; after, the source blob at the parent of the rename commit that
`git log --follow --diff-filter=R -- <candidate>` finds. It uses them only when the Stainless importer, run on those
bytes, derives the candidate byte for byte, so the pin still means "these are the inputs Stainless last built from".
Outside git, rung 4 (config-repo history) still pins, as today.
