---
title: M19 stainlex.yml design appendix (v1) — the Stainless file plan, other sources, extensions, competitors, migration paths
version: 1
status: proposed 2026-12-24 (with the M19 design)
milestone: M19
---

# M19 stainlex.yml design — appendix

Sections §5–§9 of the [M19 design](m19-stainlex-config-design-v1.md). §10–§15 are on
[appendix 2](m19-stainlex-config-design-appendix-2-v1.md).

---

## 5. The Stainless file plan (D185)

The governing rule: **config-repo files move; SDK-repo output keeps the names registries, servers and parity checks
depend on.** Row ids are those of [from Stainless](../../04-migration/from-stainless-files-v1.md).

### 5.1 The Stainless file catalogue

One constant, `stainlessFileCatalogue` (`packages/config/src/constants/stainless-file-catalogue.constant.ts`), lists
what the scan looks for. Discovery's `Migration/NotMigrated` and `Migration/LeftoverStainlessFile`, the Stainless
importer's detection and the historical-revision fallback all read it, so the list is written once.

| Entry | Where looked for | Evidence |
|---|---|---|
| `stainless.yml` | start directory; the `stainless/` folder beneath it | compatibility mode §1; tiger-data-docs pin `test/reference/tiger-data-docs-693632de/reference.json:396` (`stainless/stainless.yml`) |
| `*.stainless.yml` | start directory | honcho pin `test/reference/honcho-python-core-9be4f056/reference.json:6`, lumaai pin `test/reference/lumaai-python-6360134a/reference.json:6` (`openapi.stainless.yml`) |
| `.stainless/workspace.json` | walking up | raw 08 §5; `packages/migrate/src/constants/adoption-input-pinning.constant.ts:7-10` (grid-api) |
| `stainless/workspace.json` | walking up | same constant (scale-agentex) |
| `stainless-workspace.json` | walking up | raw 08 §5 (legacy form) |

### 5.2 What the import does with each file

| # | File | Action | Detail |
|---|---|---|---|
| C1 | `stainless.yml` | `git mv` to `stainlex.yml` in the same directory, then rewrite | Rewrites only: line 1 becomes the stainlex modeline (§2.4); `targets.node` becomes `targets.typescript` without its `edition` when `targets.typescript` is absent (today's `MigrationRewriteService`, folded in). Every other byte is kept |
| C2 | `*.stainless.yml` | One: `git mv` to `stainlex.yml`. Several: each to `<name>.stainlex.yml` | Several need a workspace pointer or `--config`, as with Stainless; the report says so |
| C3 | `.stainless/workspace.json` | `git mv` to `.stainlex/workspace.json`, then rewrite | `project` removed (hosted-only; its value is reported as `Import/NotImported`). `stainless_config` kept as the key name and repointed at the new config file. `openapi_spec` and `targets.*.output_path` re-based if the file's directory changed |
| C3b | `stainless/workspace.json` | As C3, to `.stainlex/workspace.json` at the project root the old file described | The old file's folder is the user's and is left in place if other files remain |
| C4 | `stainless-workspace.json` | As C3 | — |
| C5 | `stainless_config` key | Kept, in every workspace file stainlex writes | One name in Stainless's and stainlex's files; `workspace init` writes it too |
| C6 | Stainless modeline comment | Replaced (§2.4) | — |
| C7 | The spec with `x-stainless-*` | Unchanged | §7 |
| C8 | Transformed-spec export | Untouched; never an input | — |
| C9 | `.github/workflows/*` using `stainless-api/upload-openapi-spec-action` | Checklist line per `uses:` (file:line) | The stainlex action takes the same inputs (`apps/action/src/constants/action-inputs.constant.ts`), but its published `uses:` coordinate is not fixed (`apps/action/templates/sync-workflow.yml:13` says replace `<owner>/<repository>`). File names kept: a renamed workflow breaks branch-protection checks that name its job |
| C10 | `STAINLESS_API_KEY`, `STAINLESS_PROJECT`, OIDC trust | Checklist: delete in repository settings | Never read (P8) |
| C11–C12 | Studio branches, GitHub App | Checklist (App uninstall after `adopt`'s freeze) | — |
| — | Other files that mention `stainless.yml` (scripts, docs, CI) | Checklist line per hit of a `git grep -n` over tracked files | Failure mode "another tool still reads it" (from Stainless §4) |
| S1–S11 | `.stats.yml`, branches, release-please files, generated workflows, `bin/`, `scripts/`, README attribution, `X-Stainless-*` headers, `api.md`, `CHANGELOG.md` | Not touched | SDK-repo output: trusted publishers bind `publish-npm.yml` / `publish-pypi.yml` (raw 08 §4); headers are wire behaviour; `adopt` and parity read `.stats.yml` |

The Stainless-named config keys (`readme.include_stainless_attribution`, `client_settings.omit_stainless_headers`,
`openapi.code_samples.stainless`, `targets.typescript.options.mcp_server.host.stainless`) keep their names under the
superset rule; no neutral alias.

---

## 6. The other sources, and what cannot map (D187, D188)

### 6.1 Per source

| Source | Markers (detect) | Writes | Never writes, and why |
|---|---|---|---|
| **Fern** | `fern/fern.config.json` | From [from Fern §2](../../04-migration/from-fern-v1.md) "Maps directly" and "Maps with a transform": `organization.name`, workspace `openapi_spec` and `output_path`, `targets.*` from generator names, `package_name`, `production_repo`, `codeflow.reviewers`; `x-fern-*` through the annotation engine; `overrides.yml` and `overlays.yml` as transforms; `.fernignore` as `keep_files`. Reads `generators.yml` and `sdk-config.yml` | Fern Definition, AsyncAPI, proto, OpenRPC, Conjure (`Import/UnsupportedSourceFormat`, with `fern export`); combined multi-API SDKs (`Import/MultipleApis`, `--api`); `docs.yml` and pages (`Import/NotImported`, handed to F45); Replay history (adoption, not config) |
| **Speakeasy** | `.speakeasy/workflow.yaml` or `.speakeasy/gen.yaml` | From [from Speakeasy §2](../../04-migration/from-speakeasy-v1.md): targets, spec and output paths, `package_name`, `default_client_name`, `default_env_prefix`, `production_repo`, test switches; `x-speakeasy-*` through the engine, with `x-speakeasy-extension-rewrite` resolved first; overlays and `transformations` as transforms; `.genignore`; `gen.lock` `releaseVersion` seeds `.release-please-manifest.json` when the repo has none | Registry sources (`Import/SpecNotLocal`, export first); merged multi-input sources (`Import/MultipleApis`); `fixes` and style keys (`Import/NoEquivalent`, one line each); `management` / `features` (`Import/NotImported`); a per-target overlay applied only to its target is not expressible (`Import/PartialMapping`) |
| **Mintlify** | `docs.json` or `mint.json` with an `api` block or `$schema` naming Mintlify | `organization.name` from `name`; spec from `api.openapi`; overlays as transforms; `openapi.code_samples.mintlify` and `openapi.code_sample_languages` from `api.examples`; targets from `--target` | Navigation, theme, pages, `x-mint` (`Import/NotImported`, count only); several specs (`Import/MultipleApis`) |
| **ReadMe** (no adapter, challenge round) | none: ReadMe keeps no local file; a spec carrying `x-readme` is detected by content | The spec bootstrap's `x-readme` annotation rules: `openapi.code_samples.readme`, `code_sample_languages` from `x-readme.samples-languages`, `client_settings.default_headers` only when confirmed API headers (else Note); targets from `--target` | Docs-only `x-readme` flags and `x-default` (one `Import/NotImported` with the count); hosted guides are not in the repository, so nothing to report |

For Fern and Speakeasy, the spec-shaped mappings whose exact Stainless equivalent the maps mark UNCONFIRMED (for
example `x-fern-server-name` to a `base_url` option, `x-speakeasy-errors`) are written only where the target key is
documented; otherwise they are `Import/NoEquivalent` with the nearest key in `detail`. No mapping invents a key.

The MCP rows (M9 task 766, moved here) and the CLI rows (M10 design §7) are part of the Fern and Speakeasy tables:
`x-speakeasy-mcp` and `x-fern-mcp-*` map to `methods.*.mcp.*`; Speakeasy's `gen.yaml` `cli:` and Fern's CLI
generator map to `targets.cli.*` (tasks 1517–1520). A hand-written `x-codeSamples` in an imported spec is reported
as `Import/PartialMapping` until the maintainer rules whether it feeds generated snippets (`m8-challenge.md`
item 5).

### 6.2 The `Import/*` family

Each code is in the diagnostic catalogue with a stable meaning. Each finding carries the source location (file and
line, or file and JSON pointer), the fix, and a `detail` naming the vendor doc it was mapped from (M18's `detail`
rule).

| Code | Severity | Meaning | Fix sentence (shape) |
|---|---|---|---|
| `Import/AmbiguousSource` | Fatal | Markers of several sources found | "Pass `--from <source>`." |
| `Import/UnsupportedSourceFormat` | Fatal | The source's API is not OpenAPI | Names the vendor's export command |
| `Import/SpecNotLocal` | Error | The spec is hosted or in a registry | "Export the spec into the repository and re-run with `--spec`." |
| `Import/MultipleApis` | Error | More than one API or spec | "Pick one with `--api <name>`, run once per API in the directory that will hold its config." |
| `Import/MissingValue` | Error | A required value the source lacks and the spec cannot supply | Names the key to add |
| `Import/UntranslatableOverlay` | Error | An overlay action has no transform equivalent | Names the file, action index and why |
| `Import/NoEquivalent` | Warning | A source setting with no stainlex meaning; output may differ | "The generated SDK will differ here; compare with `stainlex diff`." |
| `Import/PartialMapping` | Warning | Mapped with loss (first example only, one idempotency header, an expanded glob) | Names what was kept |
| `Import/Guessed` | Note | A key filled from the spec bootstrap | One Note listing the keys |
| `Import/NotImported` | Note | Hosted-only, vendor pin or docs content, no effect on the SDK | Says where it belongs (F45, a checklist step, nothing) |
| `Import/ForeignAnnotationsUnread` | Note | Raised by `build`'s extension scan, not by the import: the spec carries `x-fern-*` or `x-speakeasy-*` names that no config reflects (one Note per prefix, with the count) | "Run `stainlex migrate --from <source>` to preview what they map to, then add the config." |

Buckets in the report: **mapped**, **mapped with a transform**, **guessed**, **cannot map**. Every source item lands
in exactly one. Unmapped items are never written into `stainlex.yml` as dead keys.

### 6.3 Multi-spec sources

`stainlex.yml` holds one spec, as `stainless.yml` does (F2). A source with several APIs imports one per run with
`--api`; each run writes `stainlex.yml` in the directory it runs in. Mistral's three Python targets (from Speakeasy
§5) are three runs in three directories.

---

## 7. Spec extensions (D186)

- **`x-stainless-*` are read for ever**, unchanged, as the one spelling of the 29 catalogued Stainless extensions
  (`extension-catalogue.constant.ts`). The spec is often generated, owned by another team, or shared with other
  tools, so rewriting it is not the user's to do (from Stainless §3).
- **Stainlex-only extensions are `x-stainlex-*`.** A feature that needs one adds a catalogue row with that prefix.
  The extension scan treats an unknown `x-stainlex-` name as it treats an unknown `x-stainless-` name today
  (`Config/UndocumentedKey`, Warning), so a misspelling is caught (task 1506).
- **No alias** `x-stainlex-<name>` for a Stainless extension and **no rename command**. Both add a second spelling
  for the same thing; the superset rule keeps Stainless names as they are.
- **Foreign extensions are converted once.** `x-fern-*` and `x-speakeasy-*` become config at import (resource
  tree, pagination, options) and are never read by `build`. A later spec change that adds a new `x-fern-*`
  annotation is not read; `build` raises one `Import/ForeignAnnotationsUnread` Note per foreign prefix (task 1506),
  and `stainlex migrate --from <source>` previews the mapping, so a parallel run never drifts silently (P1).

---

## 8. Competitor comparison

Sources as cited on the [importers overview §1](../../04-migration/migration-importers-overview-v1.md) (retrieved
2026-12-24).

| Vendor | Their move-to-us story | What stainlex does simpler or better |
|---|---|---|
| Fern from Stainless or Speakeasy | An engineer embedded for 5–10 business days; no published converter | One open-source command; a dry run (`stainlex migrate`) the user can rehearse alone; a deterministic result to diff |
| Fern from Mintlify / ReadMe | `fern init --mintlify`, `fern init --readme`, then a manual pass | The same `init` entry point, but it keeps the user's docs platform and feeds it SDK snippets (F36) instead of converting the site |
| Speakeasy from Stainless | Agent-assisted conversion to overlays, not deterministic (seen through a search summary, UNCONFIRMED wording) | Lossless byte copy of `stainless.yml`: no keys to re-express (P1) |
| Speakeasy, own legacy | `speakeasy migrate` lists changed files | Same "one command, list of changed files", plus the undo command and the checklist |
| Speakeasy, foreign extensions | `x-speakeasy-extension-rewrite` reads another vendor's extension without editing the spec | Stainlex reads Stainless's extensions natively and converts the others into config once, so `build` carries no foreign readers |
| Mintlify from others | Checklists, a scraper, agent help | Not a docs converter; snippets into the existing site |
| Scalar from Stainless | Reads `stainless.yml` partially; gaps silent (search summary) | Every key honoured or diagnosed; every unmapped item an `Import/*` finding |

Where stainlex is still weaker: Fern promises surface mirroring by hand; stainlex promises only what the parity
check measures, and Fern and Speakeasy repositories are not adopted (their first stainlex build is a new SDK).

---

## 9. Migration paths

| User | Today | After M19 | Commands |
|---|---|---|---|
| Stainless customer, never ran stainlex | `stainless.yml`, maybe `.stainless/workspace.json` | `init` converts; parity and `adopt` as before | `stainlex migrate` (optional preview), `stainlex init`, commit, `stainlex adopt <repo>` per SDK |
| stainlex 0.3.0 user on `stainless.yml` | Builds read it | First run of the new CLI stops with `Migration/NotMigrated` naming `stainlex init` | `stainlex init`, commit |
| stainlex 0.3.0 user who ran `init` | `stainlex.yml` and `.stainless/workspace.json` (the 0.3.0 writer's location) | `Migration/NotMigrated`: the workspace file moves | `stainlex init` (moves the workspace file only) |
| CI with `--config stainless.yml` or the action's `config_path: stainless.yml` | Works | Still works (§2.3) | none; `init` when ready |
| CI pinned to `@stainlex/cli@0.3.x` | Works | Unchanged until the pin moves | — |
| Fern, Speakeasy, Mintlify user | No path | `init` imports; their files stay | `stainlex init` |
| ReadMe user | No path | The spec bootstrap maps `x-readme` | `stainlex init --spec <exported spec>` |

**The release.** The discovery change is a `feat(config)!:` commit, so release-please bumps the minor (0.4.0;
`bump-minor-pre-major`, `release-please-config.json:10`) and lists it under breaking changes. The upgrade note is
one line: "run `stainlex init` once in each repository that has a `stainless.yml`; until then
`--config stainless.yml` keeps building, with a Warning."

**Release ordering (challenge round).** The Fatal names `stainlex init`, so it must never reach a release before
`init` imports. Task 1501 depends on 1522 and 1523 (plan), and the integration branch merges to `develop` only after
1522, 1523 and 1530, as one change. 0.4.0 is cut as soon as that merge lands, before the first GTM outreach batch
(2027-01-11), because each week adds 0.3.x users who meet the break.

**Wire contract.** The CLI result schema has one version for every document (`cliResultSchemaVersion`). The `init`
document gains `import` and the `migrate` document gains `files` and `outsideRepository`; the closed schemas refuse
new keys, so the version moves 7 → 8 once for both, recorded on F42 and in the release notes (the v5 → v6 rule).

**Compatibility mode §7** ("not during migration; stainlex reads `stainless.yml` permanently") and ruling R18 (no
precedence between `stainlex.yml` and `stainless.yml`) are superseded by D180. Task 1530 adds the dated notes.
