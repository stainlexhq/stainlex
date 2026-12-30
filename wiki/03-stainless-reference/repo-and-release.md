---
title: Repos and releases
sources:
  - https://www.stainless.com/docs/sdks/publish/
  - https://www.stainless.com/docs/sdks/configure/custom-code/
  - https://www.stainless.com/docs/sdks/test/branches/
  - https://www.stainless.com/docs/sdks/test/generated-tests/
  - https://www.stainless.com/docs/security/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/enterprise/breaking-change-detection/
  - https://www.stainless.com/docs/sdks/typescript/
  - https://www.stainless.com/docs/sdks/python/
  - https://www.stainless.com/docs/sdks/java/
  - https://www.stainless.com/docs/sdks/ruby/
  - https://www.stainless.com/docs/sdks/php/
  - https://www.stainless.com/docs/sdks/csharp/
  - https://www.stainless.com/docs/terraform/
  - https://www.stainless.com/docs/cli/
  - https://www.stainless.com/docs/mcp/docker/
retrieved: 2026-10-28
---

# Repos and releases

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records how Stainless managed the repositories behind each SDK:

- the staging and production repos;
- the branch model;
- the custom-code merge algorithm;
- release PRs, changelogs and versioning;
- publishing to each registry.

**Sources.** All retrieved 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [PUB] | https://www.stainless.com/docs/sdks/publish/ |
| [CC] | https://www.stainless.com/docs/sdks/configure/custom-code/ |
| [B] | https://www.stainless.com/docs/sdks/test/branches/ |
| [T] | https://www.stainless.com/docs/sdks/test/generated-tests/ |
| [SEC] | https://www.stainless.com/docs/security/ |
| [R] | https://www.stainless.com/docs/reference/config/ |
| [BCD] | https://www.stainless.com/docs/enterprise/breaking-change-detection/ |
| [LANG] | The per-registry sections of the docs pages /sdks/typescript, /python, /java, /kotlin, /ruby, /php, /csharp, /go, /terraform/, /cli/ and /mcp/docker/ |
| [raw 03] | [Platform and workflow notes](../99-method/raw/03-platform-and-workflow.md), including observed SDK repos |

---

## Staging and production repos

The owning features are [F37](../02-spec/f37-custom-code-preservation.md) and
[F46](../02-spec/f46-stainless-migration.md).

**Before publishing: staging repos.**
- Generated code is pushed to a **staging repo** in the Stainless-owned `stainless-sdks` GitHub org, one repo
  per language [PUB].
- The **config repo** tracks every change to the config and the spec (https://www.stainless.com/docs/quickstart-studio/).

**After publishing: production repos.**
- Code goes to a customer-owned **production repo**, one per language. It can be public or private.
- The production repo is linked through the Stainless GitHub App (`stainless-app[bot]`), set with
  `targets.*.production_repo` (`org/repo#branch`) [PUB][R].
- A Terraform provider repo must be named `terraform-provider-<name>`.
- When a production repo is linked, the custom code in the staging repo is copied into it. After that, custom
  code may be added to either repo [CC].

**Stainlex** has no staging repo. Generation writes straight into the user's repo
([P8](../01-principles/principles.md)).

## Branch model

| Branch | Lives in | Role | Source |
|---|---|---|---|
| `generated` | SDK repo | Pure generator output; never edited | [PUB][CC] |
| `next` | SDK repo | Integrated branch, holding generated plus custom code. It exists once a production repo is linked; before that, `main` plays this role | [CC] |
| `main` (or the branch from `production_repo`) | SDK repo | Release target | [PUB] |
| `release-please--*` | SDK repo | Release PR branch, based on `next` | [PUB] |
| `codegen/<b>`, `integrated/<b>`, `<b>` | SDK repo | Per config branch: generated only, then plus inherited custom code, then plus branch-only custom code. Only `<b>` is for humans | [CC] |
| `generated--merge-conflict`, `integrated--merge-conflict` | SDK repo | Created for conflict PRs | [raw 03] |
| `main`, `preview/<ref>`, `preview/base/<ref>` | Config repo | Config `main` and the PR preview branches | [raw 03] |

Branches no one may edit or force-push: `generated`, `codegen/**` and `integrated/**`. The integrated branch
must only ever be fast-forwarded [CC].

## Custom-code merge algorithm

1. **Commit.** Each codegen run commits its output to `generated`.
2. **Append.** The change is appended to the head of the integrated branch, leaving custom commits in place.
   [raw 03] describes this step as a git cherry-pick.
3. **Merge.** If the generated change touches lines a human edited, Stainless runs a **semantic three-way
   merge** (an AST-based merge) [CC].
4. **Escalate.** If that merge fails, Stainless opens a **conflict PR** (Stainless called it a "merge conflict PR"). While it is open, Stainless stops
   updating the integrated branch, and so stops updating the release PR. Merging the PR resolves the conflict
   [CC].
5. **Branch builds.** Custom code from the parent branch is included. Commits may be squashed. On merge, branch
   custom code is copied to the parent, and conflict resolutions are replayed with a rerere-style mechanism
   [CC][raw 03].

**Guidance from [CC]:**
- Prefer config over custom code.
- Put new code in new files (`src/lib`, `examples/`).
- Use Conventional Commits.
- Use `keep_files` for files that codegen would otherwise delete.

**Inspecting custom code.** All custom code is shown by `git diff generated..next` [raw 03].

**Stale release PRs.** A release PR left open for more than 60 days also pauses codegen. This was seen in a
bot note and is UNCONFIRMED as policy [raw 03].

**Stainlex** implements this algorithm in [F37](../02-spec/f37-custom-code-preservation.md).

## Release PRs, versions and changelog

The owning feature is [F38](../02-spec/f38-versioning-and-release.md).

**The release PR.**
- Every change to `next` updates a release PR against `main`, titled `release: X.Y.Z`.
- Stainless never merges it unreviewed, so the customer decides how often to release [PUB].
- Editing the PR title overrides the version, pre-release tags included.

**Versioning.**
- The first release is `0.1.0-alpha.1`.
- Bumps follow Conventional Commits:
  - `feat` → minor
  - `fix` → patch
  - breaking (`!`) → major, but only once the version is ≥ 1.0.0 [PUB]
- `docs` commits also produce a release [raw 03].

**Recommended progression** [PUB]:
1. Alpha or beta while diagnostic errors remain.
2. `0.0.x` while warnings remain. The step after alpha is usually `0.0.1`.
3. `0.x.y` while notes are unacknowledged.
4. `1.0.0` once all of the above are clean.

**Leaving alpha.** Set the version in the PR title. If there is no release PR, push an empty Conventional
Commit to `next` [PUB].

**Changelog.**
- release-please writes `CHANGELOG.md`, grouped by commit type [raw 03].
- The repo carries `release-please-config.json` and `.release-please-manifest.json` [raw 03].
- Config keys: `targets.*.publish.release.{branch, prerelease}` and the `codeflow.*` keys [R].

**Dependency security.**
- Stainless scans generator dependencies and ships fixes through the normal release PR flow.
- Customers are expected to merge release PRs regularly [SEC].

**Breaking-change detection.**
- `codeflow.detect_breaking_changes` compiles the previous release's public-API tests against the new SDK.
  Failures are reported as likely breaking changes.
- It was Enterprise-only and worked in GitHub only; Studio support was planned [R][BCD].
- Stainlex's equivalent is [F41](../02-spec/f41-breaking-change-detection.md).

## Repo artefacts

These files were observed in SDK repos. They are UNCONFIRMED as universal [raw 03][T]:

- `.stats.yml`, containing `configured_endpoints`, `openapi_spec_url`, `openapi_spec_hash` and `config_hash`
- `api.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`
- workflows: `.github/workflows/ci.yml`, `publish-<registry>.yml`, `release-doctor.yml`,
  `detect-breaking-changes.yml`
- scripts: `scripts/bootstrap`, `lint`, `test`, `mock`, `format`

The `./examples` directory belongs to the customer and is never touched by codegen [T].

## Publishing per registry

Publishing is owned by [F39](../02-spec/f39-publishing.md). Each publish runs in a GitHub workflow in the
production repo when the release PR is merged.

| Registry | Config | Credentials | Source |
|---|---|---|---|
| npm | `publish.npm: true`, or `{auth_method: oidc}` | Trusted publishing (OIDC) through `publish-npm.yml` after a first manual publish; otherwise `NPM_TOKEN` (granular tokens expire after 90 days) | [LANG] |
| JSR | `publish.jsr` | OIDC by default; `JSR_TOKEN` when `use_access_token: true` | [LANG] |
| PyPI | `publish.pypi` | OIDC (needs uv and edition `python.2025-11-20` or later), otherwise `PYPI_TOKEN`. Without OIDC, `Python/PublishingWithoutOIDC` is raised | [LANG] |
| Maven Central | `publish.maven`, `sonatype_platform` | `SONATYPE_USERNAME`, `SONATYPE_PASSWORD`, `GPG_SIGNING_KEY`, `GPG_SIGNING_PASSWORD`; namespace verified by DNS TXT | [LANG] |
| Go | none | Nothing to configure: the module is served from the git tag (`v…`) through the Go proxy. The repo must be public | [LANG] |
| RubyGems | `publish.rubygems` | `GEM_HOST_API_KEY` | [LANG] |
| Packagist | `publish.packagist` | `PACKAGIST_USERNAME`, `PACKAGIST_SAFE_KEY`; public repo only | [LANG] |
| NuGet | `publish.nuget` | `NUGET_API_KEY`; optional strong naming | [LANG] |
| Terraform Registry | `publish.hashicorp_registry` | HashiCorp GitHub App; `GPG_SIGNING_KEY` and `GPG_SIGNING_PASSWORD` (RSA or DSA keys, not ECC); GoReleaser | [LANG] |
| Homebrew / GitHub Releases (CLI) | `publish.homebrew.tap_repo` | `HOMEBREW_TAP_GITHUB_TOKEN`. Optional macOS notarisation: `MACOS_SIGN_P12`, `MACOS_SIGN_PASSWORD`, `MACOS_NOTARY_KEY`, `MACOS_NOTARY_KEY_ID`, `MACOS_NOTARY_ISSUER_ID` | [LANG] |
| Docker (MCP) | `mcp_server.publish.docker` | `DOCKERHUB_TOKEN` secret and a `DOCKERHUB_USERNAME` repo variable | [LANG] |
| PGXN (SQL) | `publish.pgxn` | UNCONFIRMED | [LANG] |
| GitHub Releases (any target) | `publish.github.release_assets` | Repo token | [R] |

**Release environment.** `codeflow.release_environment`, or a per-registry `release_environment`, runs the
publish in a protected GitHub environment [R].

**Preview packages.** Hosted preview packages were Stainless-only infrastructure:
- `pkg.stainless.com` tarballs for npm and Python;
- a staging Maven repo per Java build (2026-02).

They disappear with the hosted service ([platform workflow](platform-workflow.md)).

## Open items (UNCONFIRMED)

- The default release-please changelog sections.
- The exact cherry-pick versus semantic-merge sequence.
- The 60-day pause.
- PGXN secrets.
