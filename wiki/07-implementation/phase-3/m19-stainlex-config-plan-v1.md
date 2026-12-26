---
title: M19 stainlex.yml plan (v1) — task index, lanes, and tasks 1500–1514 (config file and importer framework)
version: 1
status: proposed 2026-12-24; written for the rulings D180–D189 of the M19 design, as revised in the challenge round
milestone: M19
---

# M19 stainlex.yml plan

> **Note (2026-12-25, user ruling N1):** the override flag of `init` and `migrate --write` is `--allow-dirty`; these pages first called it `--force`.

> **For agentic workers:** use superpowers:subagent-driven-development. Each task's brief is its section below or on
> [tasks 2](m19-stainlex-config-plan-tasks-2-v1.md) (the adapters, the commands, fixtures, proof and close). Read
> the [M19 design](m19-stainlex-config-design-v1.md) and its [appendix](m19-stainlex-config-design-appendix-v1.md)
> and [appendix 2](m19-stainlex-config-design-appendix-2-v1.md) once; a brief cites a design section, never
> restates it.

**Goal.** Make `stainlex.yml` the one config stainlex relies on (D166): `stainlex init` reads `stainless.yml` once,
writes `stainlex.yml` as a superset, retires the Stainless config-repo files with git as the undo, and imports Fern,
Speakeasy and Mintlify projects through one importer port (ReadMe's `x-readme` through the spec bootstrap). Feature milestones register stainlex-only keys
without editing M19 code.

**Spec.** [F2](../../02-spec/f02-config-file.md), [F9](../../02-spec/f09-config-bootstrap.md),
[F42](../../02-spec/f42-stainlex-cli.md), [F46](../../02-spec/f46-stainless-migration.md),
[F8](../../02-spec/f08-openapi-extensions.md), [F5](../../02-spec/f05-openapi-transforms.md); decisions D180–D189 on
the [decision log — phase 3, M19](../../06-decisions/decision-log-phase-3-m19-v1.md).

**Branches.** An integration branch from `develop`, named by the controller; lanes stack on it in
`C:/AtoaWorkspace/stainlex/worktrees/<lane>` (check a lane is free first). Draft PRs only.

## Global constraints

- **Conventions** ([code](../conventions/code-conventions-v1.md), [naming](../conventions/naming-conventions-v1.md)):
  files at most 300 lines, functions at most 60, complexity at most 8; `I`-prefixed interfaces in `interfaces/`;
  ports in `ports/`; adapters `services/<source>.config-importer.ts`; typed exceptions; detailed JSDoc; no
  `eslint-disable`.
- **Evidence.** Stainless and vendor shapes come from the pins and docs in design appendix 2 §12, or are marked
  UNCONFIRMED in code and on the F-page. No invented key, default or diagnostic.
- **P3.** No clock, randomness or unordered iteration in detect, plan or render. LF only.
- **P8.** No network in a spec; no hosted name in written files.
- **No silent drop (P1).** Every source item lands in one report bucket; cannot-map items are `Import/*` findings.
- **No output change.** Every SDK golden, parity and conformance spec passes unchanged; fixtures task 1528 renames
  change names only.
- **Breaking change marker and release order.** Task 1501's commit is `feat(config)!:` so release-please bumps the
  minor. 1501 depends on 1522 and 1523, so its Fatal never exists without an `init` that imports, and the integration
  branch merges to `develop` only after 1522, 1523 and 1530 have landed on it. No `release/*` cut takes M19 in parts.

## Review focus

Each failure mode is pinned by a named test; a reviewer checks it exists and fails without the fix.
1. **A Stainless config is read from the working tree.** `it('stops with Migration/NotMigrated when only stainless.yml exists')` (1501).
2. **A leftover is silently ignored.** `it('raises Migration/LeftoverStainlessFile beside stainlex.yml')` (1501).
3. **The migration PR's breaking check fails.** `it('builds a pre-migration base revision from stainless.yml')` (1533).
4. **A file git cannot restore is deleted.** `it('refuses a modified stainless.yml without --allow-dirty')` (1509).
5. **Sources go despite Errors.** `it('keeps the sources when the import has an Error')` (1510).
6. **The Stainless copy is lossy.** `it('keeps every byte but the modeline and the node rename')` (1515).
7. **A re-run re-imports.** `it('changes nothing on a second init')` (1516, 1529).
8. **A Stainless user's SDK changes.** The before/after build compare (1529).
9. **A stainlex key shadows a Stainless key.** `it('fails when a stainlex key equals a stainless key')` (1503).
10. **Adoption cannot pin after migration.** `it('pins rung 2 through the pre-migration bytes in git')` (1525).
11. **The undo does not undo.** `it('the printed undo command restores the pre-import tree byte for byte')` (1509).
12. **The escape hatch is silent.** `it('warns Migration/NotMigrated for --config stainless.yml')` (1501).

---

## Task index

| Task | Title | Size | Depends on | Lane |
|---|---|---|---|---|
| 1500 | Stainless file catalogue and scan | S | — | L1 |
| 1501 | Working-tree discovery reads only stainlex names | M | 1500, 1522, 1523 | L3 |
| 1502 | Workspace file written and read under `.stainlex/` | S | 1500 | L1 |
| 1503 | `stainlex_keys` front-matter and key origin | M | — | L2 |
| 1504 | Stainlex key sets and schema composition | M | 1503 | L2 |
| 1505 | Schema URL, npm copy and SchemaStore entry | S | 1504 | L2 |
| 1506 | `x-stainlex-*` prefix and the unread-foreign Note | S | 1507 | L2 |
| 1507 | Importer port, types and `Import/*` codes | M | — | L4 |
| 1508 | Source detection | S | 1507 | L4 |
| 1509 | Working-tree guard, `git mv` and `git rm` | M | 1507 | L4 |
| 1510 | Plan apply and resume ordering | M | 1507, 1509 | L4 |
| 1511 | Merge with the bootstrap guess and YAML render | M | 1507 | L5 |
| 1512 | Overlay to transforms translator | M | 1507 | L5 |
| 1513 | Ignore files to `keep_files` | S | 1507 | L5 |
| 1514 | Spec annotation conversion engine | L | 1507, 1511 | L5 |
| 1515 | Stainless importer | L | 1500, 1502, 1507, 1510 | L6 |
| 1516 | Stainless resume and leftover handling | S | 1515 | L6 |
| 1517 | Fern importer: config files | M | 1511, 1512, 1513 | L7 |
| 1518 | Fern annotation rules | M | 1514, 1517 | L7 |
| 1519 | Speakeasy importer: config files | M | 1511, 1512, 1513 | L8 |
| 1520 | Speakeasy annotation rules | M | 1514, 1519 | L8 |
| 1521 | Mintlify importer and the `x-readme` bootstrap rules | M | 1511, 1512, 1514 | L9 |
| 1522 | `init` detects and imports | L | 1508, 1510, 1511, 1515 | L10 |
| 1523 | `migrate` becomes the read-only preview | M | 1522 | L10 |
| 1524 | CLI wiring, help and reference | S | 1522, 1523 | L10 |
| 1525 | `adopt` pins through the pre-migration bytes in git | S | 1515 | L10 |
| 1526 | Action discovery and messages | S | 1501 | L3 |
| 1527 | Conformance fixtures stage `.stainlex/` | M | 1501, 1502 | L11 |
| 1528 | Test fixtures and specs follow the new discovery | L | 1501, 1502 | L11 |
| 1529 | Import acceptance and the before/after build proof | L | 1501, 1516, 1518, 1520, 1521, 1522 | L12 |
| 1530 | Wiki, docs and the upgrade note | M | 1522, 1523 | L12 |
| 1531 | Website: schema URL and migration pages (website repo) | S | 1505, 1530 | L12 |
| 1532 | Self-review and close | S | all | L12 |
| 1533 | Historical revisions read the Stainless names | M | 1500, 1501 | L3 |

**Count:** 34 tasks: 12 S, 17 M, 5 L.

**Critical path:** 1507 → 1509 → 1510 → 1515 → 1522 → 1523 → 1501 → 1528 → 1529 → 1532 (with 1500 → 1515 and
1502 → 1515 alongside). 1501 sits after 1523 on purpose (release order); 1527, 1528, 1526 and 1533 follow it.

**Cross-milestone.** M9 v2, M10 v2, M11 v2 and M20 register stainlex-only keys through 1503 and 1504 (design §2.6);
their key-registering tasks depend on **1504**. Tasks that read a stainlex key into the SDK model depend on M8 v2's
seam, not on M19. **Shared files (seam reconciliation, `m8-challenge.md` rows 5 and 32):** M8 704 and 705 type the
existing config keys and merge first, and M19 1503–1504 rebase on them; no M8 task edits `extension-scan.service.ts`,
so 1506 has no M8 dependency, and 707's catalogue constants (`extension-catalogue.constant.ts`,
`honoured-extensions.constant.ts`) merge first only if 1506 touches them (its brief does not). The CLI `-cli`
repository default and the method `cli.format` `jsonl` choice are M8's (707, 705), not M19 tasks. No feature lane may
merge the integration branch to `develop` ahead of 1530 (release order).

## Lanes

Twelve lanes; at most five heavy (build or full test runs) at once. Heavy lanes are marked **H**.

| Lane | Tasks | Starts when | Heavy |
|---|---|---|---|
| L1 config-files | 1500, 1502 | wave 1 | — |
| L2 key-registry-and-extensions | 1503, 1504, 1505, 1506 | wave 1 (1506 after 1507) | — |
| L3 discovery-switch | 1501, 1533, 1526 | after 1523 | — |
| L4 framework | 1507, 1508, 1509, 1510 | wave 1 | — |
| L5 translators | 1511, 1512, 1513, 1514 | after 1507 | H (1514) |
| L6 stainless-importer | 1515, 1516 | after 1500, 1502, 1510 | H |
| L7 fern | 1517, 1518 | after 1511–1513; 1518 after 1514 | — |
| L8 speakeasy | 1519, 1520 | as L7 | — |
| L9 mintlify-and-x-readme | 1521 | after 1511, 1512, 1514 | — |
| L10 commands | 1522, 1523, 1524, 1525 | after 1515 | H (1522) |
| L11 fixture-sweep | 1527, 1528 | after 1501 | H |
| L12 proof-and-docs | 1529, 1530, 1531, 1532 | after L6–L10 | H (1529) |

Wave 1 runs L1, L2 and L4 (none heavy). Wave 2 adds L5 and L6 (two heavy). Wave 3 adds L7–L10. Wave 4 runs L3
then L11 after 1523. Wave 5 is L12. Five lanes are heavy (L5, L6, L10, L11, L12), and L12's heavy task
(1529) waits on L5–L11, so at most four heavy lanes ever overlap.

---

## Tasks 1500–1514

### Task 1500: Stainless file catalogue and scan (S)
- **Files.** `packages/config/src/constants/stainless-file-catalogue.constant.ts` (`stainlessFileCatalogue`, design
  appendix §5.1, each entry `name` and `searchScope`); `interfaces/i-stainless-file-catalogue-entry.ts`;
  `services/stainless-file-scan.service.ts` (`findStainlessFiles(startDirectory): IFoundStainlessFile[]`, sorted);
  `workspace-file-names.constant.ts` keeps the Stainless names only through the catalogue.
- **Tests.** One case per catalogue entry; `it('walks up for workspace files and not for configs')`; sorted output.
- **Commit:** `feat(config): catalogue the Stainless config files in one place`. **Depends on:** —.

### Task 1501: Working-tree discovery reads only stainlex names (M)
- **Files.** `workspace-discovery.service.ts` (design §2.2 rules 1–5; `configFileNames` becomes `stainlex.yml`;
  the leftover scan after rules 2–3; `listCandidatePaths` keeps the Stainless names); `config-discovery-step.enum.ts`
  (drop the two Stainless current-directory steps; add `historicalStainlessConfig` for 1533);
  `workspace-file-reader.service.ts` (working-tree search reads `.stainlex/workspace.json` only);
  `config-diagnostic.service.ts` (`reportNotMigrated`, `reportLeftoverStainlessFile`, with `detail`);
  `config-file-not-found.exception.ts` (message names `stainlex.yml`, `stainlex init`, and any `*.stainlex.yml`);
  an explicit pointer to a catalogue name raises `Migration/NotMigrated` at Warning (design §2.3); the Fatal's fix names
  `--config stainless.yml` and the action's `config_path`;
  the diagnostic catalogue rows for `Migration/NotMigrated` (Fatal) and `Migration/LeftoverStainlessFile` (Error);
  retire `Migration/AmbiguousConfigFile`'s current-directory use.
- **Tests.** The design §2.2 table, one case per rule; `it('stops with Migration/NotMigrated when only stainless.yml exists')`;
  `it('stops with Migration/NotMigrated for a .stainless/workspace.json')`;
  `it('raises Migration/LeftoverStainlessFile beside stainlex.yml')`; `it('reads --config stainless.yml without a diagnostic')`;
  `it('lists *.stainlex.yml in the not-found message')`; `it('warns Migration/NotMigrated for --config stainless.yml')`;
  the existing discovery specs updated.
- **Commit:** `feat(config)!: discovery reads only stainlex.yml and .stainlex/workspace.json`. **Depends on:** 1500,
  1522, 1523 (release order: the Fatal names `init`, which must already import).

### Task 1502: Workspace file written and read under `.stainlex/` (S)
- **Files.** `workspace-file-writer.service.ts:85` joins `stainlexWorkspaceFileName`; `stainless_config` stays the
  written key (D185); `spec-file-not-found.exception.ts` and
  `packages/core/src/exceptions/missing-output-path.exception.ts` name `.stainlex/workspace.json`;
  `apps/cli/src/services/workspace-command.service.ts` description; `workspace init` and the bootstrap `init` write
  `.stainlex/.gitignore` (`*`, `!.gitignore`, `!workspace.json`) when absent (design §2.3a).
- **Tests.** `it('writes .stainlex/workspace.json')`; `it('writes .stainlex/.gitignore once and never over one')`; the
  writer and fallback specs updated; `workspace init` CLI spec.
- **Commit:** `fix(config): write the workspace file under .stainlex`. **Depends on:** 1500.

### Task 1503: `stainlex_keys` front-matter and key origin (M)
- **Files.** `tools/generate-key-ownership.mjs` (read `stainlex_keys`; emit `origin`; fail on a pattern in both
  lists across pages); `tools/verify-wiki.py` (accept the optional field; one owner per key; no overlap with any
  `stainless_keys`); `interfaces/i-feature-key-ownership.ts` and `i-key-ownership-entry.ts` (`origin:
  KeyOrigin`); `enums/key-origin.enum.ts`; `key-ownership-registry.service.ts` (`findOrigin`); regenerated
  `key-ownership.constant.ts`.
- **Tests.** Generator fixtures under `tools/` specs: `it('emits stainlex keys with origin stainlex')`;
  `it('fails when a stainlex key equals a stainless key')`; registry spec for `findOrigin`; `--check` stays green.
- **Commit:** `feat(config): stainlex-only keys declared in F-page front-matter`. **Depends on:** —.

### Task 1504: Stainlex key sets and schema composition (M)
- **Files.** `interfaces/i-stainlex-key-definition.ts`, `i-stainlex-key-set.ts`;
  `constants/stainlex-key-sets.constant.ts` (`stainlexKeySets`, empty); `services/stainlex-config-schema.service.ts`
  (compose fragments into a clone of `stainlessConfigSchema` at each key path, `$id` and `title`; a path through a
  map `*` or item `[]` lands in `additionalProperties` / `items`); `honoured-keys.constant.ts` (append honoured key-set
  patterns); `interfaces/i-stainlex-config.ts` (`extends IStainlessConfig`, no members yet);
  `config.module.ts` exposes the composed schema; core's `configSchema` returns it; a harness check
  (`tools/check-stainlex-key-sets.mjs`, wired into `pnpm harness`) compares key sets with `stainlex_keys`.
- **Tests.** `it('places a fragment at a nested path')`, `it('places a fragment under a map entry')`,
  `it('leaves the Stainless schema unchanged')`, a spec-only fake key set that is honoured and validated; harness
  check fixture fails on a mismatch.
- **Commit:** `feat(config): compose stainlex key fragments onto the Stainless schema`. **Depends on:** 1503.

### Task 1505: Schema URL, npm copy and SchemaStore entry (S)
- **Files.** `packages/config/src/constants/config-schema-url.constant.ts`
  (`https://stainlex.dev/schema/stainlex.json`, the one place it is spelled); `apps/cli` build step writes
  `schema/stainlex.json` and `package.json` `files` lists it; `packages/bootstrap` init emitter writes the modeline
  line 1; `docs/cli/schemastore-entry.json` (the catalog entry for `stainlex.yml` and `*.stainlex.yml` with the
  unversioned `url` and a `versions` map of `/schema/<version>/stainlex.json`, for the maintainer to submit).
- **Tests.** `it('ships the schema the CLI prints')` (pack spec); `it('writes the stainlex modeline first')` (init
  spec); the hosted-name guard spec passes.
- **Commit:** `feat(cli): publish the stainlex.yml schema with the CLI`. **Depends on:** 1504.

### Task 1506: `x-stainlex-*` prefix and the unread-foreign Note (S)
- **Files.** `packages/sdk-model/src/services/extension-scan.service.ts:20` (a prefix list from
  `constants/extension-prefixes.constant.ts`: `x-stainless-`, `x-stainlex-`; foreign prefixes `x-fern-`,
  `x-speakeasy-` counted and reported once per prefix as `Import/ForeignAnnotationsUnread`, Note, design appendix
  §7); F8 note.
- **Tests.** `it('warns on an unknown x-stainlex- extension')`; `it('does not alias x-stainlex-skip to x-stainless-skip')`;
  `it('notes unread x-fern- annotations once with their count')`.
- **Commit:** `feat(sdk-model): recognise the x-stainlex- extension family`. **Depends on:** 1507 (the code row).

### Task 1507: Importer port, types and `Import/*` codes (M)
- **Files.** `packages/migrate/src/ports/config-importer.port.ts` (design §4.1); `enums/import-source.enum.ts`,
  `import-file-change-kind.enum.ts`; `interfaces/i-import-detect-request.ts`, `i-import-source-match.ts`,
  `i-import-context.ts`, `i-import-plan.ts`, `i-import-file-change.ts`, `i-import-checklist-item.ts`,
  `i-annotation-rule.ts`; the eleven `Import/*` rows in
  `packages/diagnostics/src/constants/diagnostic-catalogue.constant.ts` (design appendix §6.2);
  `migrate.module.ts` holds an empty `configImporters` list.
- **Tests.** Catalogue spec covers the new codes; a type-level spec for a fake importer.
- **Commit:** `feat(migrate): the config importer port`. **Depends on:** —.

### Task 1508: Source detection (S)
- **Files.** `services/import-detection.service.ts` (run every importer's `detect`; apply `--from`; Fatal
  `Import/AmbiguousSource`; ignore foreign sources when `stainlex.yml` exists, design §4.5).
- **Tests.** none, one, two sources; `--from` picks; `--from` naming an absent source is a usage error.
- **Commit:** `feat(migrate): detect the import source`. **Depends on:** 1507.

### Task 1509: Working-tree guard, `git mv` and `git rm` (M)
- **Files.** `services/working-tree-guard.service.ts` (design §3.3: tracked and unmodified, via the git commands in
  `@stainlex/repo`; not-a-work-tree; `--allow-dirty`); `services/import-file-mover.service.ts` (one interface for a move
  and a remove: `git mv` / `git rm --quiet` for tracked files, plain rename and unlink otherwise; under `--allow-dirty`,
  copy every touched file to `.stainlex/backup/<path>` first); `packages/repo` git command service gains `move` and
  `remove`; `exceptions/import-working-tree-unsafe.exception.ts` (exit `2`, names files); the undo command builder
  (git form, and the backup form under `--allow-dirty`).
- **Tests.** `it('refuses a modified stainless.yml without --allow-dirty')`; untracked; staged; not a work tree;
  `it('backs up and renames outside a git work tree with --allow-dirty')`; `it('moves with git mv so history follows')`;
  `it('the printed undo command restores the pre-import tree byte for byte')`, run on a scripted repository and on a
  plain directory under `--allow-dirty`.
- **Commit:** `feat(migrate): guard the working tree before moving files`. **Depends on:** 1507.

### Task 1510: Plan apply and resume ordering (M)
- **Files.** `services/import-plan-apply.service.ts` (atomic writes through core's `AtomicFileService` pattern,
  `.stainlex/.gitignore` when absent, then moves, then removes through 1509's mover; retire sources only with zero
  Errors). No record file (D189 as revised).
- **Tests.** `it('keeps the sources when the import has an Error')`; a failure injected after the writes leaves a
  state 1516 can finish.
- **Commit:** `feat(migrate): apply an import plan`. **Depends on:** 1507, 1509.

### Task 1511: Merge with the bootstrap guess and YAML render (M)
- **Files.** `services/imported-config-merge.service.ts` (mapped keys over the F9 guess for the same spec;
  `Import/Guessed` once with the key list); reuse `@stainlex/bootstrap`'s `InitYamlEmitterService` for rendering
  (export what it needs; no second emitter).
- **Tests.** a mapped key wins over the guess; a guessed key is listed; bytes stable; the result loads.
- **Commit:** `feat(migrate): fill an import's gaps from the spec bootstrap`. **Depends on:** 1507.

### Task 1512: Overlay to transforms translator (M)
- **Files.** `services/overlay-transform.service.ts` (Overlay 1.0 `actions[]`: `update` → `merge`, `remove: true`
  → `remove`; `reason` names file and index; refuse filters and recursive descent it cannot prove equal, U-M19-2).
- **Tests.** Mistral's `python-overlay.yaml` shape (one remove); an update; an untranslatable filter →
  `Import/UntranslatableOverlay`; the produced transforms run through `@stainlex/openapi` on a fixture spec.
- **Commit:** `feat(migrate): translate OpenAPI overlays into transforms`. **Depends on:** 1507.

### Task 1513: Ignore files to `keep_files` (S)
- **Files.** `services/ignore-file.service.ts` (lines to paths; comments and blanks skipped; globs expanded against
  tracked files; an unexpandable glob → `Import/PartialMapping`).
- **Tests.** paths; a glob; a negation line reported.
- **Commit:** `feat(migrate): carry ignore files into keep_files`. **Depends on:** 1507.

### Task 1514: Spec annotation conversion engine (L)
- **Files.** `services/spec-annotation-conversion.service.ts` (one spec walk; rows `IAnnotationRule`: extension
  name, placement, converter to config fragments; fragments merged into the planned config in the shared field
  order; conflicting fragments → `Import/PartialMapping`); `constants/annotation-config-targets.constant.ts` (the
  documented config keys a rule may write, from the key-ownership table, so no rule invents a key).
- **Tests.** a fake rule table builds a resource tree from group and method names; pagination scheme dedup by
  shape; a rule writing an undocumented key fails at construction.
- **Commit:** `feat(migrate): convert vendor spec annotations into config`. **Depends on:** 1507, 1511.
