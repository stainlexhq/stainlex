---
title: The M19 stainlex.yml proof (v1)
version: 1
status: draft 2026-12-26
milestone: M19
---

# The M19 stainlex.yml proof (v1)

Milestone M19 of **stainlex**, the open-source SDK generator with the full functionality of Stainless, made
`stainlex.yml` the one config and wrote the importers for Stainless, Fern, Speakeasy and Mintlify projects. This page
traces each decision, D180 to D189, to its code and to the tests that hold it. It then shows that the tests of the
plan's review focus fail without their fix, and lists what is **not** proven.

The decisions, the design and the plan of M19 are on the planning branch `docs/p3-plans-v2` until it is merged:
`decision-log-phase-3-m19-v1.md`, `m19-stainlex-config-design-v1.md` and `m19-stainlex-config-plan-v1.md`. The section
numbers below are the design's.

Paths are from the repository's root. `config`, `core`, `migrate` and `sdk-model` stand for `packages/<name>/src`.

## 1. Decisions to code and tests

| D | Decision | Code | Tests |
|---|---|---|---|
| D180 | Discovery reads only `stainlex.yml`; an explicit pointer reads any name, and warns on a Stainless one; a past revision still reads the Stainless names | `config/services/config-choice.service.ts`, `config/services/workspace-discovery.service.ts`, `config/constants/stainless-file-catalogue.constant.ts` | `workspace-discovery.migration.spec.ts`: "stops with Migration/NotMigrated when only stainless.yml exists", "raises Migration/LeftoverStainlessFile beside stainlex.yml", "warns Migration/NotMigrated for --config stainless.yml". `workspace-discovery.historical.spec.ts`: "builds a pre-migration base revision from stainless.yml", "a working-tree build never takes the fallback" |
| D181 | Stainless keys stay verbatim; stainlex's own keys are declared per feature and composed onto the Stainless schema | `config/constants/stainlex-key-sets.constant.ts`, `config/services/stainlex-config-schema.service.ts`, `tools/generate-key-ownership.mjs`, `tools/check-stainlex-key-sets.mjs` | `stainlex-config-schema.service.spec.ts`: "leaves the Stainless schema unchanged", "validates a composed key and still accepts an unknown key". `tools/harness.spec.ts`: "fails when a stainlex key equals a stainless key", "fails on a key set that disagrees with stainlex_keys, in either direction" |
| D182 | One schema URL, a copy in the npm package, a SchemaStore entry, and the comment on line 1 | `config/constants/config-schema-url.constant.ts`, `apps/cli/tools/pack-cli.mjs`, `docs/cli/schemastore-entry.json`, `migrate/services/migration-rewrite.service.ts` | `stainlex-config-schema.service.spec.ts`: "carries the stainlex id and title". `pack-cli.spec.ts`: "ships the schema the CLI prints". `stainless.config-importer.spec.ts`: "replaces the Stainless modeline behind a byte-order mark and keeps the mark". **The URL does not serve yet, see §3** |
| D183 | `init` detects and imports; `migrate` previews, and `migrate --write` applies through the same pipeline | `core/services/init-import.service.ts`, `migrate/services/import-pipeline.service.ts`, `migrate/services/import-detection.service.ts` | `init.acceptance.spec.ts`: "imports a committed Stainless project with git mv, and the printed undo restores it", and one import each for Mintlify, Fern and Speakeasy. `init-stainless-layouts.acceptance.spec.ts`: "migrate --write follows the config --config names to its new name" |
| D184 | Files go without a prompt when git can restore them; otherwise the import refuses unless `--allow-dirty`; an Error keeps the sources | `migrate/services/working-tree-guard.service.ts`, `migrate/services/import-plan-apply.service.ts`, `migrate/services/import-file-mover.service.ts` | `working-tree-guard.service.spec.ts`: "refuses a modified stainless.yml without --allow-dirty", "the printed undo command restores the pre-import tree byte for byte". `import-plan-apply.service.spec.ts`: "keeps the sources when the import has an Error", and the same for a Fatal |
| D185 | Config files move; files of the SDK repositories keep their names; workflows and secrets go to a checklist | `migrate/services/stainless.config-importer.ts`, `migrate/services/stainless-workspace-rewrite.service.ts`, `migrate/services/stainless-import-checklist.service.ts` | `stainless.config-importer.spec.ts`: "moves .stainless/workspace.json, drops project and repoints stainless_config", "lists each workflow step using the upload action and each line naming stainless.yml", "writes no hosted name into any file it plans" |
| D186 | `x-stainless-*` is read for ever; stainlex's own extensions are `x-stainlex-*`; another tool's annotations are converted once | `sdk-model/constants/extension-prefixes.constant.ts`, `sdk-model/services/extension-scan.service.ts`, `migrate/services/spec-annotation-conversion.service.ts` | `extension-scan.service.spec.ts`: "does not alias x-stainlex-skip to x-stainless-skip", "notes unread x-fern- annotations once with their count" |
| D187 | One importer port, one adapter per source, one pipeline | `migrate/ports/config-importer.port.ts`, `migrate/importer.wiring.ts`, the four `migrate/services/*.config-importer.ts` | `config-importer.port.spec.ts`: "registers the Stainless, Fern, Speakeasy and Mintlify importers". `init.acceptance.spec.ts`: "maps x-readme with no flag: init --spec sets the ReadMe sample keys" |
| D188 | What cannot map is a finding with its place and its fix, never a dead key | `migrate/services/import-finding.ts`, `migrate/services/speakeasy-finding.service.ts`, `migrate/constants/import-diagnostic-codes.constant.ts` | `speakeasy.config-importer.spec.ts`: "reports every style key, fix flag and build hook once, with its reason, and carries none". `fern.config-importer.spec.ts`: "maps the CLI of cli-generator: its binary name and tap, and names the rest". `import-verdict.acceptance.spec.ts`: "names the key of every value it guessed or could not find" |
| D189 | The same input writes the same bytes; a second run imports nothing; a stopped run is finished; `adopt` reads the old bytes from git | `migrate/services/stainless.config-importer.ts`, `migrate/services/adoption-input-pinning.service.ts` | `stainless.config-importer.resume.spec.ts`: "finishes a half-done import", "refuses a diverged stainlex.yml", "changes nothing on a second init". `import-pipeline.service.spec.ts`: "plans the same bytes twice from the same files". `adoption-input-pinning.service.spec.ts`: "pins rung 2 through the pre-migration bytes in git" |

## 2. The review-focus tests fail without their fix

The plan names twelve ways this work could go wrong, each with a test. For each one the code was broken as the table
says, its test was run, and the code was put back. Every test passed on the code as it is.

| # | What could go wrong | How the code was broken | Test that failed | What it saw |
|---|---|---|---|---|
| 1 | A Stainless config is read from the working tree | Discovery took the Stainless file as the config | "stops with Migration/NotMigrated when only stainless.yml exists" | discovery did not stop |
| 2 | A leftover file is ignored | The leftover finding was left out | "raises Migration/LeftoverStainlessFile beside stainlex.yml" | no finding |
| 3 | The breaking check of the migration pull request fails | A past revision was read by the rules of today | "builds a pre-migration base revision from stainless.yml" | the run stopped on `Migration/NotMigrated` |
| 4 | A file that git cannot restore is deleted | A changed file counted as safe | "refuses a modified stainless.yml without --allow-dirty" | the import was still refused, by a second check, but for another reason |
| 5 | Sources go despite Errors | Sources were always retired | "keeps the sources when the import has an Error" and "a Fatal" | the sources were gone |
| 6 | The copy of the Stainless config loses something | The copy lost its last line break | "keeps every byte but the modeline and the node rename" | the texts differ |
| 7 | A second run imports again | Sources were never retired | "changes nothing on a second init" | the source was found again |
| 8 | A Stainless user's SDK changes | The import changed one setting, the name of the idempotency header | `import-build-compare.process.spec.ts`, the pagination project | `src/client.ts` and a test of the SDK differ |
| 9 | A stainlex key hides a Stainless key | The comparison of the two lists was left out | "fails when a stainlex key equals a stainless key" | the generator passed |
| 10 | `adopt` cannot pin after the migration | git was not asked for the old bytes | "pins rung 2 through the pre-migration bytes in git" (2 cases) | not pinned |
| 11 | The undo does not undo | The printed commands left out the restore | "the printed undo command restores the pre-import tree byte for byte" | the moved files were not back |
| 12 | The way around the stop is silent | The warning was left out | "warns Migration/NotMigrated for --config stainless.yml" | no warning |

Row 4 is guarded twice: without the first check, the check that git can write the file back exactly still refuses it.

## 3. Not proven

| What | Why | Who closes it |
|---|---|---|
| **The schema URL serves the schema.** On 2026-12-26 `https://stainlex.dev/schema/stainlex.json` answered 404, so an editor finds no schema through the comment on line 1 that `init` writes | Task 1531 is in the website's repository and is not done | 1531, before the release of 0.4 |
| The copy per release, `/schema/<version>/stainlex.json`, never changes | The same task | 1531 |
| SchemaStore accepts the entry (U-M19-6) | It is submitted once the URL serves | the maintainer, after 1531 |
| Stainless's `config_hash` is the MD5 of the config's bytes (U-M19-1) | It cannot be checked from outside Stainless. One pinned public SDK matches it | nobody: `adopt` has another way to pin |
| Every Overlay 1.0 path means the same to stainlex as the specification says (U-M19-2) | The two path languages differ. The translator refuses filters and recursive descent it cannot prove equal, with `Import/UntranslatableOverlay` | a report from a user |
| The Fern annotation rules on a real project (U-M19-3) | The one pinned Fern project does not hold its spec. The rules are tested on files written from Fern's documentation | the first Fern user |
| `mint.json`, the older Mintlify file (U-M19-4) | Only `name` and `api` are read; the renames of its other fields are not confirmed | the first user with that file |
| Rewriting the workflow of a Stainless user (U-M19-5) | The stainlex action has no published `uses:` address, so the import prints a checklist | the release of the action |
| The same bytes on two machines | The tests run an import twice on one machine. CI's determinism job compares two machines for `init` on a plain spec, not for an import | a fixture in that job, if it is wanted |
| Every conformance fixture builds the same before and after its import, as a test | The test (1529) compares three projects. All 46 fixtures were compared once by hand, and only the line `config_hash` of `.stats.yml` differed | accepted: 46 double builds are too slow for a gate |
| The import inside the GitHub Action, on GitHub | The Action's specs run it locally; no workflow was run | the release of 0.4 |

**Changed from the design.** Its proof 1 asks for byte-identical SDKs. One line differs, `config_hash` in
`.stats.yml`: it is the hash of the config's bytes, and the import replaces the config's first-line comment.

## 4. Tasks

Tasks 1500 to 1530 and 1533 are merged on `feat/p3-integration`, with the review fixes of 738, 1501 and 1533. Task 1531
is open, in the website's repository. Task 1532 is this page.
