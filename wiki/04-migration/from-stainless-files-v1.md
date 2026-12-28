---
title: Moving from Stainless — every file a Stainless user has, and its stainlex equivalent
sources:
  - ../06-decisions/decision-log-phase-3-v2.md (D166)
  - compatibility-mode.md
  - repo-adoption.md
  - publishing-handover.md
  - ../99-method/raw/08-migration-research.md
  - packages/config/src/constants/workspace-file-names.constant.ts
  - packages/config/src/services/workspace-discovery.service.ts
  - packages/repo/src/constants/hosted-stainless-identifiers.constant.ts
  - packages/artefacts/src/services/stats-file.service.ts
  - https://github.com/stainless-api/upload-openapi-spec-action (retrieved 2026-12-24)
  - https://www.stainless.com/docs/migrate/ (retrieved 2026-12-24; now redirects to https://www.anthropic.com/news/anthropic-acquires-stainless)
retrieved: 2026-12-24
---

# Moving from Stainless — every file a Stainless user has

Decision [D166](../06-decisions/decision-log-phase-3-v2.md) changes the Stainless move from "keep reading
`stainless.yml` for ever" to "read it once, write `stainlex.yml`, then retire every Stainless file". This
page is the file inventory that ruling needs. For each file a Stainless customer has, it records what the
file is, which repository it lives in, what stainlex does with it **today** (as coded on
`docs/p3-plans-v2`), and the **proposed** stainlex equivalent. It then flags the moves that can hurt a user:
deleting their files, renaming things a registry or an API server depends on, and editing a spec they may
not own. The key-by-key map of the config itself stays on [key mapping](key-mapping.md); this page is about
files. Proposals are inputs to the M19 `stainlex.yml` design, not decisions.

Two repository kinds recur below. The **config repo** is wherever `stainless.yml` lives: the hosted
Stainless config repo, or (more often after the wind-down) the customer's API repo
([publishing handover H3](publishing-handover.md)). The **SDK repo** is each production SDK repository
(`generated`, `next`, `main`), described on [repo adoption](repo-adoption.md).

> **Conflict to resolve in M19.** [Compatibility mode §7](compatibility-mode.md) still says "not during
> migration; stainlex reads `stainless.yml` permanently". D166 amends that. The page is left as written;
> M19 must add a dated note there once the deletion rule below is settled.

---

## 1. Config-repo files

| # | File | What it is | Today in stainlex | Proposed equivalent | Risk |
|---|---|---|---|---|---|
| C1 | `stainless.yml` | The generator config: targets, resources, settings ([config reference](../03-stainless-reference/config-reference.md)) | Read natively, every documented key honoured or diagnosed ([key mapping](key-mapping.md)). Discovery step 4 (`ConfigDiscoveryStep.currentDirectoryStainlessYml`). `stainlex.yml` beside it is Fatal `Migration/AmbiguousConfigFile` (ruling R18) | **`stainlex.yml`**, written by setup as a superset (same keys, same meaning, plus stainlex-only keys). The old file is removed in the same commit (`git mv` then rewrite, so history follows) | **High**: deletes a user file. See §4 |
| C2 | `*.stainless.yml` (per-project form, for example `openapi.stainless.yml`) | Same content, named per project when one directory holds several | Discovery step 5: exactly one is read; two or more without a workspace file is Fatal | **`stainlex.yml`** when it is the only one; **`<name>.stainlex.yml`** when several exist (UNCONFIRMED: no stainlex per-project form exists yet) | High, as C1 |
| C3 | `.stainless/workspace.json` | Workspace file: `project`, `openapi_spec`, `stainless_config`, `targets.<name>.output_path`, all relative to the file ([raw 08 §5](../99-method/raw/08-migration-research.md)) | Read, second in precedence after `.stainlex/workspace.json` (`workspaceFileNames`). `project` raises a Note and is otherwise ignored. **`stainlex workspace init` still writes `.stainless/workspace.json`** (`workspace-command.service.ts`, `workspace-file-writer.service.ts` joins `stainlessWorkspaceFileName`) | **`.stainlex/workspace.json`**, already read first and already the only place `generator_version` is honoured. Setup moves the file, drops `project`, and points the config key at `stainlex.yml` | Medium: the directory may hold other tools' files (none documented) |
| C4 | `stainless-workspace.json` | Legacy workspace file, same keys | Read, third in precedence | `.stainlex/workspace.json` | Low |
| C5 | Key `stainless_config` inside the workspace file | Path to the config | Read under that name in all three files (`IWorkspaceFile.stainless_config`) | Keep accepting it; M19 decides whether `.stainlex/workspace.json` gets a neutral key (for example `config`) as the written form | Low |
| C6 | `# yaml-language-server: $schema=https://app.stainless.com/config.schema.json` comment at the top of C1 | Editor schema hint; the URL returned 522 on 2026-10-28 | Left in place; the language server substitutes stainlex's bundled schema. `migrate --write` defers the rewrite until the schema location is decided ([compatibility mode §2](compatibility-mode.md)) | Rewritten to stainlex's schema URL as part of writing `stainlex.yml` (the file is new, so "never edit the user's comments" no longer blocks it) | Low |
| C7 | The OpenAPI spec, with `x-stainless-*` extensions | The API description; Stainless customers annotated it with 28 extensions plus `x-enum-descriptions` ([extension map](key-mapping-extensions.md)) | Read unchanged; all 42 extension rows honoured | **Unchanged by default.** See §3 | **High** if rewritten |
| C8 | The transformed spec exported from Stainless | The spec after `openapi.transforms`, from the Studio export | Never an input; used only as a migration check ([compatibility mode §1](compatibility-mode.md)) | Kept outside the repo, or under an ignored migration folder, until parity passes; then discarded | None |
| C9 | `.github/workflows/stainless-push.yml` (or similar) using `stainless-api/upload-openapi-spec-action/build@v1`, `/preview@v1`, `/merge@v1` | Spec sync: uploads the spec and config to Stainless on push or PR ([raw 08 §4](../99-method/raw/08-migration-research.md); action pinned at `test/reference/upload-openapi-spec-action-60a7f887`) | The stainlex action accepts the same inputs; `stainless_api_key`, `org`, `project` raise one `Migration/HostedServiceKey` Note each (`hostedServiceActionInputs`) ([F40](../02-spec/f40-preview-builds-and-ci.md) acceptance 2) | The `uses:` line points at the stainlex action; the file is renamed to a stainlex name (proposal: `.github/workflows/stainlex.yml`; UNCONFIRMED, no stainlex name is fixed). Hosted inputs are deleted rather than ignored | Medium: a renamed workflow can break branch-protection required checks that name the old job |
| C10 | Repository secrets and variables `STAINLESS_API_KEY`, `STAINLESS_PROJECT`, Stainless OIDC trust | Authenticated the action and `stl` | Detected (`hostedStainlessIdentifiers`); never used | Deleted. Stainlex needs no credentials ([H11](publishing-handover.md)) | Low; secrets cannot be read back, so deletion is one-way but harmless |
| C11 | Config branches `preview/<ref>` from Studio | Draft config edits | None | Ordinary git branches; nothing to rename | None |
| C12 | The Stainless GitHub App installation and `stainless-app[bot]` | Pushed generated commits, opened release and conflict PRs | Adoption scans custom workflow lines for the bot name and raises `Adoption/HostedReferenceInCustomCode` | A customer-owned GitHub App ([H1](publishing-handover.md)); uninstall is a manual org-admin step stainlex can only check | Medium: order matters (freeze first) |

---

## 2. SDK-repo files

The governing rule for this section: **generated output keeps the names users, registries and parity checks
already depend on.** D166 says "every Stainless file moves to its stainlex equivalent". For the files below
the equivalent *is* the same path, because stainlex already generates them and renaming them would be a
breaking change for someone outside the repo.

| # | File | What it is | Today in stainlex | Proposed equivalent | Risk if renamed |
|---|---|---|---|---|---|
| S1 | `.stats.yml` | `configured_endpoints`, sometimes `openapi_spec_url`, `openapi_spec_hash`, `config_hash` | Written by `StatsFileService` with the endpoint count and MD5 hashes of the raw inputs ([D24](../06-decisions/decision-log-phase-1.md)); `openapi_spec_url` left out. Read by adoption as a detection signal | **Keep `.stats.yml`**. Its name carries no vendor, and adoption detection and parity read it | Adoption detection and any customer badge script break |
| S2 | Branches `generated`, `next`, `main` | Generated output, integrated branch, release target | Same model ([F37](../02-spec/f37-custom-code-preservation.md)) | Keep | Every open PR and release config breaks |
| S3 | Branches `codegen/*`, `integrated/*`, `generated--merge-conflict`, `integrated--merge-conflict` | Stainless working branches | Archived as tags `archive/stainless/…` then deleted ([repo adoption §6](repo-adoption.md)) | Keep that behaviour | None |
| S4 | `release-please-config.json`, `.release-please-manifest.json` | release-please state and presentation | Preserved verbatim and honoured; unknown fields are an Error ([repo adoption §5](repo-adoption.md), [F38](../02-spec/f38-versioning-and-release.md)) | Keep. They belong to release-please, not to Stainless | Version sequence restarts |
| S5 | `.github/workflows/ci.yml`, `publish-npm.yml`, `publish-pypi.yml`, `release-doctor.yml`, `create-releases.yml`, `detect-breaking-changes.yml` | Generated CI and publish workflows | Regenerated under the same names | **Keep the names.** npm and PyPI trusted publishers bind the workflow *file name* (`publish-npm.yml`, `publish-pypi.yml`) ([raw 08 §4](../99-method/raw/08-migration-research.md)) | **High**: a rename silently breaks OIDC publishing at the next release |
| S6 | Customer workflows naming hosted pieces (for example lithic-node's `stlc-*.yml`) | Custom code | Preserved; hosted names in added lines raise `Adoption/HostedReferenceInCustomCode` (Error) | Left to the customer; stainlex reports file and line | Custom code is never rewritten |
| S7 | `bin/check-release-environment`, `bin/publish-npm`, `bin/publish-pypi`, `scripts/{bootstrap,format,lint,mock,test}` | Generated helpers | Regenerated | Keep | Contributor docs and CI break |
| S8 | Custom code (no marker file) | Stainless has no ignore file; custom code is `diff(generated, next)` | Same convention; `targets.*.keep_files` protects whole files ([F37](../02-spec/f37-custom-code-preservation.md)) | Keep. No `.stainlexignore` is needed | n/a |
| S9 | README attribution and `X-Stainless-*` request headers (`x-stainless-lang`, `x-stainless-retry-count` and others) | Output content controlled by `readme.include_stainless_attribution` and `client_settings.omit_stainless_headers` | Generated as Stainless does, for parity | **Keep by default.** Header names are wire behaviour: an API server or gateway may log or route on them. Any rename is an opt-in, versioned change (UNCONFIRMED how many servers read them) | **High**: a wire-level breaking change |
| S10 | `CHANGELOG.md`, `api.md`, `.devcontainer/`, `Brewfile`, `packages/mcp-server/` | Generated output | Regenerated or preserved as today | Keep | Users' links break |
| S11 | Staging repos in `stainless-sdks` | Stainless's copy of each SDK; may hold custom code and conflict PRs | Mirror before access ends ([overview](overview.md)) | Archive the mirror; nothing in the production repo changes | Data loss if not mirrored in time |

---

## 3. Spec extensions: why stainlex should not rename them by default

The user's spec is often **not theirs to edit**: it may be generated from server code, owned by another team,
fetched from a URL, or shared with docs tools and other generators. Rewriting `x-stainless-skip` to a new
prefix in such a spec either fails (no write access), is overwritten by the next server build, or breaks the
other consumers that read it.

Precedent: Speakeasy solves the same problem without touching vendor extensions. A top-level
`x-speakeasy-extension-rewrite` map tells its generator to read another vendor's extension as its own
(https://www.speakeasy.com/docs/speakeasy-reference/extensions, retrieved 2026-12-24). Fern says its team
"translates" `x-stainless-*` annotations during an assisted migration, with no published tool
(https://buildwithfern.com/lp/leave-stainless, retrieved 2026-12-24).

Proposal for M19, in order of preference:

1. **Read `x-stainless-*` for ever**, as today. Zero work for the user (P11) and zero risk to other consumers.
2. Optionally also accept an `x-stainlex-*` spelling, so new specs never mention Stainless. Same meaning,
   one prefix per file; both in one spec is a Warning (UNCONFIRMED: no such spelling exists today).
3. Offer the rename only as `stainlex migrate --write --rename-extensions`, only for a spec file inside the
   repository, only on a clean git tree, and only in its own commit.

---

## 4. Deleting `stainless.yml` and the other Stainless files safely

D166 deletes `stainless.yml` after migration and leaves "automatic or confirmed" to M19. The failure modes:

| Failure | How it happens | Guard |
|---|---|---|
| Lost local edits | The user had uncommitted changes to `stainless.yml` | Refuse on a dirty tree for any file setup touches; never delete an untracked file |
| History break | Delete-and-create loses `git log --follow` | `git mv stainless.yml stainlex.yml`, then rewrite in a second commit, or one commit with the rename detected |
| Rollback impossible | The Stainless state is gone before parity passes | Delete only after `stainlex migrate` reports zero Errors; the rollback is `git revert` |
| Another tool still reads it | A docs build, a script, or a sibling team's CI reads `stainless.yml` | Grep the repo for the file name and list hits in the report before deleting |
| Ambiguity re-appears | Both files exist after a partial run | Already Fatal (`Migration/AmbiguousConfigFile`); the message names the half-finished migration and the command to finish it |

Proposed command shape (names UNCONFIRMED):

- `stainlex migrate` — dry run by default. Prints the plan: every file to create, move, rewrite or delete,
  and every key it cannot map.
- `stainlex migrate --write` — applies the plan with `git mv`, asks once for confirmation in a terminal,
  and requires `--yes` in CI.
- Nothing outside the repository and nothing on GitHub (secrets, App, branch protection) is changed; those
  appear as a checklist in the report.

---

## 5. The full list, in one place

| Stainless file | Repo | Proposed stainlex equivalent |
|---|---|---|
| `stainless.yml` | config | `stainlex.yml` (superset) |
| `*.stainless.yml` | config | `stainlex.yml`, or `<name>.stainlex.yml` when several |
| `.stainless/workspace.json` | config | `.stainlex/workspace.json` |
| `stainless-workspace.json` | config | `.stainlex/workspace.json` |
| `stainless_config` key | config | Still read; written key decided in M19 |
| `$schema` comment (Stainless URL) | config | stainlex schema URL in the new file |
| `x-stainless-*` in the spec | config / API | Unchanged; optional `x-stainlex-*` alias |
| Transformed-spec export | none | Discarded after parity |
| `stainless-push.yml` (upload-openapi-spec-action) | config / API | stainlex action workflow (proposed `stainlex.yml` under `.github/workflows/`) |
| `STAINLESS_API_KEY`, `STAINLESS_PROJECT`, OIDC trust | config / API | Deleted |
| Studio `preview/<ref>` branches | config | Plain branches |
| Stainless GitHub App, `stainless-app[bot]` | org | Customer-owned App |
| `.stats.yml` | SDK | Same file |
| `generated` / `next` / `main` | SDK | Same branches |
| `codegen/*`, `integrated/*`, merge-conflict branches | SDK | `archive/stainless/…` tags |
| `release-please-config.json`, manifest | SDK | Same files |
| `ci.yml`, `publish-*.yml`, `release-doctor.yml`, `create-releases.yml`, `detect-breaking-changes.yml` | SDK | Same names (trusted publishers bind them) |
| `bin/*`, `scripts/*` | SDK | Same names |
| Custom code (diff `generated..next`) | SDK | Same convention; `keep_files` |
| README attribution, `X-Stainless-*` headers | SDK output | Same by default; opt-in change |
| `CHANGELOG.md`, `api.md`, `packages/mcp-server/` | SDK | Same |
| Staging repos (`stainless-sdks`) | Stainless org | Archived mirror |
| Docs Platform Astro project (`*.stldocs.app`) | `stainless-sdks` | Forked project, self-hosted ([F45](../02-spec/f45-docs-site.md), phase 5) |
| Hosted MCP (`*.stlmcp.com`) | hosted | Self-hosted image or Worker ([F31](../02-spec/f31-mcp-server.md)) |

Stainless-named **keys** inside the config also need a ruling, because a superset keeps them:
`readme.include_stainless_attribution`, `client_settings.omit_stainless_headers`,
`openapi.code_samples.stainless`, `targets.typescript.options.mcp_server.host.stainless` and the deprecated
`targets.node`. Proposal: keep each as written (the superset promise) and, where useful, add a neutral
alias that `migrate --write` may offer.
