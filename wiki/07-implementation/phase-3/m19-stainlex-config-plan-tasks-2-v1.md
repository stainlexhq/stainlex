---
title: M19 stainlex.yml plan, tasks 2 (v1) — importers, commands, fixtures, proof and close (1515–1533)
version: 1
status: proposed 2026-12-24 (with the M19 plan)
milestone: M19
---

# M19 stainlex.yml plan — tasks 2

> **Note (2026-12-25, user ruling N1):** the override flag of `init` and `migrate --write` is `--allow-dirty`; these pages first called it `--force`.

The task briefs 1515–1533 of the [M19 plan](m19-stainlex-config-plan-v1.md), whose global constraints, review
focus and lanes apply. Design references are to the [M19 design](m19-stainlex-config-design-v1.md), its
[appendix](m19-stainlex-config-design-appendix-v1.md) and [appendix 2](m19-stainlex-config-design-appendix-2-v1.md).

---

## The importers

### Task 1515: Stainless importer (L)
- **Files.** `packages/migrate/src/services/stainless.config-importer.ts` (`detect` through `StainlessFileScanService`;
  `plan` per design appendix §5.2: C1 and C2 moves and the text rewrite, C3–C5 workspace move with `project` dropped
  and `stainless_config` repointed, the discovery invariant of design §4.2 step 5, checklist lines for C9–C12 and a
  `git grep -n` of tracked files naming `stainless.yml`);
  `migration-rewrite.service.ts` gains the modeline rewrite beside the `targets.node` rename (design §2.4), using
  `configSchemaUrl` from 1505's constant; registration in `migrate.module.ts`.
- **Tests.** `it('keeps every byte but the modeline and the node rename')` on `every-key`; per-project one and two;
  `.stainless/workspace.json`, `stainless/workspace.json` and the legacy file; the `stainless/` folder (workspace
  repointed); the 0.3.0 `init` shape (workspace move only); checklist lines for a workflow using
  `upload-openapi-spec-action` with file and line; no hosted name in written files.
- **Commit:** `feat(migrate): import stainless.yml into stainlex.yml`. **Depends on:** 1500, 1502, 1507, 1510.

### Task 1516: Stainless resume and leftover handling (S)
- **Files.** `stainless.config-importer.ts` (with `stainlex.yml` present: derive, compare bytes, finish or raise
  `Migration/LeftoverStainlessFile`, design §4.5); no record is read.
- **Tests.** `it('finishes a half-done import')`; `it('refuses a diverged stainlex.yml')`; `it('changes nothing on a second init')`.
- **Commit:** `feat(migrate): resume a half-finished Stainless import`. **Depends on:** 1515.

### Task 1517: Fern importer: config files (M)
- **Files.** `services/fern.config-importer.ts` (markers `fern/fern.config.json`; read `generators.yml` and
  `sdk-config.yml`, `fern/apis/<name>/` for `--api`; from Fern §2 "Maps directly" rows; overrides and overlays
  through 1512; `.fernignore` through 1513; `Import/UnsupportedSourceFormat` for Fern Definition and non-OpenAPI
  specs; `Import/NotImported` for `docs.yml`, groups, version pins, `whitelabel`, `snippets`; the CLI generator rows
  moved from M10 (M10 design §7): its binary name → `targets.cli.binary_name`, its Rust output `Import/NoEquivalent`
  saying the CLI becomes Go); interfaces for the
  two Fern file shapes typed from Fern's reference (cited per field).
- **Tests.** the private-gpt pin (design appendix 2 §13); `sdk-config.yml` variant; `fern/apis` with two APIs
  (`Import/MultipleApis`, then `--api`); Fern Definition (Fatal); a CLI generator entry sets `binary_name`.
- **Commit:** `feat(migrate): import a Fern project's config`. **Depends on:** 1511, 1512, 1513.

### Task 1518: Fern annotation rules (M)
- **Files.** `constants/fern-annotation-rules.constant.ts` (one row per from Fern §2 transform row whose target key
  is documented: `x-fern-sdk-group-name` / `-method-name`, `x-fern-pagination`, `x-fern-streaming`, `x-fern-ignore`,
  `x-fern-type-name`, `x-fern-global-headers`, `x-fern-idempotency-headers`, `x-fern-retries`,
  `x-fern-sdk-variables`, `x-fern-availability`, `x-fern-examples` (→ `readme.example_requests`), auth extensions;
  the MCP rows moved from M9 task 766 (M9 design 2 §4): `x-fern-mcp-name` / `x-fern-mcp-description` →
  `methods.*.mcp.tool_name` / `description`, `mergedTools` and `customTools` `Import/NoEquivalent`; the "Cannot
  map" rows as `Import/NoEquivalent` or `Import/NotImported`); the Fern adapter passes them to 1514.
- **Tests.** `test/fixtures/import/fern/annotations/` hand-written from Fern's docs, each extension citing its URL
  (U-M19-3); one test per rule.
- **Commit:** `feat(migrate): convert x-fern annotations into config`. **Depends on:** 1514, 1517.

### Task 1519: Speakeasy importer: config files (M)
- **Files.** `services/speakeasy.config-importer.ts` (markers `.speakeasy/workflow.yaml`, `.speakeasy/gen.yaml`;
  from Speakeasy §2 "Maps directly" rows; overlays and `transformations` through 1512; `.genignore` through 1513;
  registry sources `Import/SpecNotLocal`; merged inputs and several targets `Import/MultipleApis`; `fixes`, style
  keys `Import/NoEquivalent`; `management` / `features` `Import/NotImported`; `gen.lock` `releaseVersion` seeds a
  `.release-please-manifest.json` write when none exists; the `gen.yaml` `cli:` rows moved from M10 (M10 design §7):
  `cliName` → `targets.cli.binary_name`, `envVarPrefix` → `client_settings.default_env_prefix`, `packageName` →
  `targets.cli.options.go_module_path_override`, `generateRelease` `Import/NotImported` (release files are always
  written), `removeStutter`, `interactiveTheme`, `enableCustomCodeRegions` `Import/NoEquivalent`); interfaces typed
  from the pinned files.
- **Tests.** the mistral pin (three `Import/SpecNotLocal`); `mistral-exported` with `--api`; `gen.yaml` alone asks
  for `--spec`; manifest seeded only when absent; a `cli:` block fixture maps each row.
- **Commit:** `feat(migrate): import a Speakeasy project's config`. **Depends on:** 1511, 1512, 1513.

### Task 1520: Speakeasy annotation rules (M)
- **Files.** `constants/speakeasy-annotation-rules.constant.ts` (from Speakeasy §2 transform rows with documented
  targets: `x-speakeasy-group` / `-name-override`, `x-speakeasy-pagination`, `x-speakeasy-retries` (milliseconds to
  seconds), `x-speakeasy-globals`, `x-speakeasy-ignore`, `x-speakeasy-deprecation-message`,
  `x-speakeasy-usage-example`, `x-speakeasy-server-id`; the MCP rows moved from M9 task 766 (M9 design 2 §4):
  `x-speakeasy-mcp.{name, description, disabled}` → `methods.*.mcp.{tool_name, description}` and `mcp: false`,
  `scopes` and the four annotations `Import/NoEquivalent` naming them; Terraform entity extensions
  `Import/NoEquivalent`); `x-speakeasy-extension-rewrite` resolved before the walk.
- **Tests.** `test/fixtures/import/speakeasy/annotations/`; one test per rule; the rewrite map makes a foreign
  extension read as its Speakeasy twin.
- **Commit:** `feat(migrate): convert x-speakeasy annotations into config`. **Depends on:** 1514, 1519.

### Task 1521: Mintlify importer and the `x-readme` bootstrap rules (M)
- **Files.** `services/mintlify.config-importer.ts` (markers `docs.json` / `mint.json` with Mintlify's `$schema` or
  an `api` block; from Mintlify §1 map; targets from `--target`, TypeScript default with one `Import/Guessed` Note);
  `constants/readme-annotation-rules.constant.ts` (`x-readme` rows per from Mintlify §2, design appendix §6.1), run
  by 1514's engine from the spec bootstrap path of `init` whenever the spec carries `x-readme`; no ReadMe adapter, no
  `--from readme`.
- **Tests.** the mintlify-guides pin (name only, "needs a spec" finding); `api-block`; `init --spec` on an `x-readme`
  fixture sets `openapi.code_samples.readme` and `code_sample_languages` with no flag.
- **Commit:** `feat(migrate): import Mintlify projects and map x-readme`. **Depends on:** 1511, 1512, 1514.

---

## The commands

### Task 1522: `init` detects and imports (L)
- **Files.** `packages/core/src/services/init-command.service.ts` (detect through `ImportPipelineService`; no
  source: today's bootstrap path; a source: plan, check, guard, apply, lint; design §3.1); new
  `packages/migrate/src/services/import-pipeline.service.ts` (design §4.2 steps 1–7);
  `interfaces/i-init-request.ts` (`from`, `apiName`, `isForced`), `i-init-outcome.ts` (`import` member: source,
  file changes, checklist, findings, undo command); `apps/cli/src/schemas/cli-result.schema.ts` and
  `cli-result-schema-version.constant.ts` (7 → 8, once for the `init` and `migrate` changes, design appendix §9).
  Importers return `configText`, not fragments (2026-12-25, L9 review): the pipeline owns the text-to-text merge of
  the importer's config over the F9 bootstrap guess (design §4.2 step 3), through 1511's merge service.
- **Tests.** `init.acceptance.spec.ts` gains one case per source; ambiguous sources Fatal; `--allow-dirty`; the printed undo
  line; JSON document validates against the v8 schema.
- **Commit:** `feat(core): init imports a Stainless, Fern, Speakeasy or Mintlify project`. **Depends on:**
  1508, 1510, 1511, 1515.

### Task 1523: `migrate` previews the import and `--write` applies it (M)
- **Files.** `packages/core/src/services/migrate-command.service.ts` (build the pipeline's plan; without `--write`
  write nothing and add the **Files** and **Outside the repository** sections; with `--write` apply through the same
  pipeline as `init`; no source: "Nothing to migrate" and exit `0`; `--from <source>` previews a foreign source even
  with `stainlex.yml` present, never writing over it, design §3.2); `packages/migrate/src/services/migration-report.service.ts`;
  `migrate-write.service.ts` removed with its spec (its rename moved into 1515);
  `apps/cli/src/services/migrate-command.service.ts` (`--write` and `--allow-dirty` call the pipeline; help says it is the
  same as `init`); `migrate-result.schema.ts` (v8, shared with 1522).
- **Tests.** `cli-program.migrate.spec.ts`: preview lists every planned change; `--write` applies and matches `init`'s
  result byte for byte; no source; foreign preview with `stainlex.yml` present; `--check-export` unchanged.
- **Commit:** `feat(cli): migrate --write applies the import through init's pipeline`. **Depends on:** 1522.

### Task 1524: CLI wiring, help and reference (S)
- **Files.** `apps/cli/src/services/init-command.service.ts` (`--from`, `--api`, `--allow-dirty`; description "Set stainlex
  up here: import an existing Stainless, Fern, Speakeasy or Mintlify project, or guess a config from the spec.");
  `migrate` gains `--from` and `--allow-dirty` beside `--write`; regenerated CLI reference (`cli-command-doc.service.ts` output) and `apps/cli/README.md` rows.
- **Tests.** `cli-program.init.spec.ts` flag parsing; `cli-reference.spec.ts`, `cli-readme.spec.ts` regenerated.
- **Commit:** `feat(cli): init's import flags`. **Depends on:** 1522, 1523.

### Task 1525: `adopt` pins through the pre-migration bytes in git (S)
- **Files.** `packages/migrate/src/services/adoption-input-pinning.service.ts` (rung 2: when the candidate MD5 misses,
  read the pre-migration source bytes from git, design §4.6: `HEAD:<source>` before commit, else the rename commit's
  parent via `git log --follow --diff-filter=R`; use them only when the Stainless importer derives the candidate from
  them byte for byte; the `Inputs, rung 2:` line says so); `packages/repo` history service gains the rename lookup.
- **Tests.** `it('pins rung 2 through the pre-migration bytes in git')`, uncommitted and committed; a candidate edited
  after migration is not pinned this way.
- **Commit:** `feat(migrate): adopt pins a migrated config through git history`. **Depends on:** 1515.

### Task 1526: Action discovery and messages (S)
- **Files.** `apps/action/src/constants/action-inputs.constant.ts` (`config_path` description: "Path to the
  stainlex.yml config"); `apps/action/src/services/build-mode.service.ts` (an unmigrated repository surfaces
  `Migration/NotMigrated` in the job summary with the fix); regenerated action metadata.
- **Tests.** build-mode spec: unmigrated checkout fails with the code; `config_path: stainless.yml` still builds.
- **Commit:** `fix(action): name stainlex.yml and the init fix`. **Depends on:** 1501.

### Task 1533: Historical revisions read the Stainless names (M)
- **Files.** `packages/config/src/interfaces/i-discovery-request.ts` (`isHistoricalRevision`);
  `workspace-discovery.service.ts` (rules 3–5 fall back to the catalogue's names with
  `historicalStainlessConfig`, design §2.2); `packages/core/src/services/diff-side-build.service.ts` and
  `build-source.service.ts` set it for a base side; `preview` base builds likewise.
- **Tests.** `it('builds a pre-migration base revision from stainless.yml')`; `diff --breaking` across a scripted
  migration commit reports nothing; a working-tree build never takes the fallback.
- **Commit:** `feat(core): diff and preview read a pre-migration base`. **Depends on:** 1500, 1501.

---

## Fixtures, proof, docs and close

### Task 1527: Conformance fixtures stage `.stainlex/` (M)
- **Files.** `packages/core/src/services/conformance-fixture.service.ts:247` (the staged copy is written as
  `stainlex.yml` with a `.stainlex/workspace.json`, so the source fixtures keep their evidence names and conformance
  raises no pointer Warning, design §2.3);
  `packages/conformance/src/constants/conformance-paths.constant.ts` comments.
- **Tests.** the conformance suite passes unchanged (run alone, `--maxWorkers=2`).
- **Commit:** `test(conformance): stage fixtures with a stainlex workspace file`. **Depends on:** 1501, 1502.

### Task 1528: Test fixtures and specs follow the new discovery (L)
- **Files.** Every spec and spec-support file that relies on discovering `stainless.yml`, `*.stainless.yml` or
  `.stainless/workspace.json` in a working directory (find with `git grep -l` over `*.spec.ts`, `*.spec-support.ts`,
  `test/`, `tools/`). Rule per file: a stainlex-authored fixture is renamed `stainlex.yml` (and its workspace file
  moved); a Stainless evidence fixture (`test/parity/*`, real-config acceptance, pinned configs) keeps its name and
  the spec passes `--config` or a `.stainlex/workspace.json` pointer and expects the one `Migration/NotMigrated`
  Warning.
- **Tests.** the affected suites pass with no golden or SDK output change (diff of generated trees before and after
  is empty).
- **Commit:** `test: fixtures follow stainlex.yml discovery`. **Depends on:** 1501, 1502.

### Task 1529: Import acceptance and the before/after build proof (L)
- **Files.** `test/fixtures/import/**` (design appendix 2 §13 table); `packages/migrate/src/services/import.acceptance.spec.ts`;
  `test/import-build-compare.spec.ts` (for each Stainless fixture with a spec: `build --config stainless.yml` before
  `init`, `build` by discovery after it, compare trees byte for byte, one binary); determinism compare covers the
  import outputs.
- **Tests.** every §13 row; proofs 1–3 of §13.
- **Commit:** `test(migrate): import acceptance and the no-change build proof`. **Depends on:** 1501, 1516, 1518,
  1520, 1521, 1522.

### Task 1530: Wiki, docs and the upgrade note (M)
- **Files.** Dated notes (2026-12-24, M19) on F2 (discovery, schema URL, `stainlex_keys`), F8 (`x-stainlex-*`), F9
  (`init` imports), F42 (`init` flags, `migrate --write` retired), F46 (the new flow), compatibility mode §1, §2, §7
  (superseded by D180, R18 retired), from Stainless (rulings taken), the four `from-*` pages and the importers
  overview (codes and commands as built); F42 records result schema v8; `docs/cli/quickstarts/migrate-from-stainless.md`
  (line 10's "reads an unchanged `stainless.yml`" becomes the `init` flow; lines 19–62 rewritten) and
  `docs/cli/commands/migrate.md` (`--write` now applies the import); every CI snippet in `docs/cli` uses a pinned
  `npx @stainlex/cli@<version>`; `docs/cli/guides/github-actions.md` and `gitlab-ci.md` cache `.stainlex/cache` and
  `.stainlex/monitor-state.json`, never all of `.stainlex/`; the root `README.md` migration section; a `CHANGELOG`
  upgrade line through the `feat!` commit body (with the `--config` escape).
- **Tests.** `python tools/verify-wiki.py` (once, `timeout 900`); the docs link check;
  `it('has no unpinned npx @stainlex/cli in a CI snippet')` (a docs spec greps `docs/cli` code blocks).
- **Commit:** `docs: stainlex.yml, init imports, and the 0.4 upgrade note`. **Depends on:** 1522, 1523.

### Task 1531: Website: schema URL and migration pages (S, website repo)
- **Files.** In `C:/AtoaWorkspace/stainlex/website`: serve `/schema/stainlex.json` from the CLI package's
  `schema/stainlex.json` at build, and `/schema/<version>/stainlex.json` for each published CLI version (immutable); update the migration and "moving from" pages to `stainlex init`. Outside this
  repository: the controller dispatches it and the maintainer approves the website PR.
- **Tests.** the site build; the URL returns the CLI's bytes.
- **Commit:** `feat(site): serve the stainlex.yml schema`. **Depends on:** 1505, 1530.

### Task 1532: Self-review and close (S)
- **Files.** A proof page `wiki/07-implementation/phase-3/m19-stainlex-config-proof-v1.md`: each of D180–D189
  traced to its code and named test; the review-focus tests confirmed to fail without their fix; open U-rows.
- **Tests.** `pnpm build`, `pnpm lint:check`, `pnpm harness`, the affected suites, verify-wiki.
- **Commit:** `docs(wiki): M19 proof`. **Depends on:** all M19 tasks.
