---
title: Publishing handover — replacing every hosted Stainless piece
sources:
  - https://www.stainless.com/docs/sdks/publish/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/typescript/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/python/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/publish/automate-builds/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/test/branches/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/mcp/remote/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/docs-platform/ (retrieved 2026-10-28)
  - https://scalar.com/resources/stainless-wind-down (retrieved 2026-10-28; competitor-authored)
  - ../99-method/raw/03-platform-and-workflow.md
  - ../99-method/raw/08-migration-research.md
---

# Publishing handover — replacing every hosted Stainless piece

Stainlex is an open-source SDK generator with the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. Stainless was a hosted service, so much of the publishing machinery
around a customer's SDKs ran on Stainless infrastructure or under Stainless identities. This page lists
every one of those pieces and the local replacement that stainlex uses for each. Every replacement runs
on the customer's machine or in the customer's own CI, with no hosted stainlex service and no telemetry
(decision D7 in the [decision log](../06-decisions/decision-log.md); [P8](../01-principles/principles.md)).
The owning features are [F39](../02-spec/f39-publishing.md) (publishing),
[F40](../02-spec/f40-preview-builds-and-ci.md) (previews and CI),
[F31](../02-spec/f31-mcp-server.md) (MCP) and [F45](../02-spec/f45-docs-site.md) (docs).

Archive copies of every source: `https://web.archive.org/web/2026*/<url>`.

---

## 1. The inventory

| # | Hosted piece | What it did | Replacement | Owner |
|---|---|---|---|---|
| H1 | **Stainless GitHub App** and `stainless-app[bot]` | Pushed generated commits, cherry-picked onto `next`, opened release and conflict PRs, and authenticated the Stainless Action through OIDC | A GitHub App the customer owns (the codegen bot), used by the stainlex CI workflows | [F40](../02-spec/f40-preview-builds-and-ci.md) |
| H2 | **Staging repos** in the `stainless-sdks` org | A copy of each SDK. Stainless built there first, and custom code could live there. Conflict PRs opened there | None. Stainlex writes straight to the production repo's `generated` branch. Mirror the staging repos before access ends ([overview](overview.md)) | [F37](../02-spec/f37-custom-code-preservation.md) |
| H3 | **Stainless config repo** and Studio branches | Held `stainless.yml` and the config branches (`preview/<ref>`) | Commit the config beside the spec in the customer's API repo. Config branches become ordinary git branches | [F40](../02-spec/f40-preview-builds-and-ci.md) |
| H4 | **Spec sync**: hourly URL polling, or the `upload-openapi-spec-action` | Triggered codegen when the spec changed | The stainlex CI action on spec pushes and PRs, or a scheduled workflow that polls the URL | [F40](../02-spec/f40-preview-builds-and-ci.md) |
| H5 | **Registry trust**: npm and PyPI trusted publishers, plus token secrets | Allowed the production repo's publish workflows to publish | Kept. Re-checked against the workflows stainlex generates (§3) | [F39](../02-spec/f39-publishing.md) |
| H6 | **Preview packages** on `pkg.stainless.com` | Installable tarballs from branch and preview builds | Packed artefacts attached to the CI run, or prerelease publishes under a preview tag, both from the customer's CI | [F40](../02-spec/f40-preview-builds-and-ci.md) |
| H7 | **Hosted spec for mock tests**: `openapi_spec_url` on Stainless storage, enabled by `organization.upload_spec` | `scripts/mock` downloaded the spec from there | The spec is committed into the SDK repo, and `scripts/mock` reads the local file | [F35](../02-spec/f35-tests-and-mock-server.md) |
| H8 | **Docs site** at `*.stldocs.app` | Built from an Astro project in `stainless-sdks`, deployed on Cloudflare | Fork the Astro project, regenerate SDKJSON with stainlex, and host it on any static host | [F45](../02-spec/f45-docs-site.md) |
| H9 | **Hosted MCP** at `*.stlmcp.com` | A paid, already-deprecated remote MCP server | The self-hosted Docker image or the generated Cloudflare Worker | [F31](../02-spec/f31-mcp-server.md) |
| H10 | **Studio**, build history and diagnostics UI | Editing, builds, diagnostics and the build log | The self-hosted Studio, or the CLI's `stainlex preview` | [F43](../02-spec/f43-studio.md) |
| H11 | **Stainless API key and OIDC** in the API repo | Authenticated `stl` and the Action | Delete them. Stainlex needs no credentials of its own | [F42](../02-spec/f42-stainlex-cli.md) |
| H12 | **Breaking-change detection** (Enterprise) | Compiled the previous SDK's tests in CI | `detect-breaking-changes` in the customer's CI ([output parity](output-parity.md)) | [F41](../02-spec/f41-breaking-change-detection.md) |

---

## 2. H1: replacing the GitHub App and the bot

The Stainless App was installed from the dashboard (Release → Production repos) with access to selected
repos. Source: https://www.stainless.com/docs/sdks/publish/, retrieved 2026-10-28.

**The replacement is a GitHub App the customer creates and owns**, with contents and pull-request write
access to the SDK repos. Its private key is stored as a CI secret, and stainlex workflows mint a
short-lived token from it.

**Why an App rather than the default token.** lithic-node has already done this. Its
`release-please.yml` mints a token from a customer-owned App, with an in-file comment explaining that
releases made with the workflow's default token would not trigger the publish workflows
([raw 08 §8](../99-method/raw/08-migration-research.md)). The same constraint applies to stainlex's
codegen and release workflows.

**Order matters:**

1. **Freeze Stainless.** Switch off spec sync and the Action (H4), then remove the Stainless App's
   access to the repo. Stainless was still committing in September 2026, so skipping this risks a
   Stainless commit and a stainlex commit landing on `generated` at the same time
   ([repo adoption §2](repo-adoption.md)).
2. **Install the customer App,** then run `stainlex adopt`.
3. **Clean up.** Remove the Stainless App from branch-protection and ruleset bypass lists. Archive its
   working branches ([repo adoption §6](repo-adoption.md)).

**Verify:**

- the org's installed apps no longer list Stainless;
- `git log generated` shows no `stainless-app[bot]` commit after the freeze timestamp;
- a test push from the customer App to a scratch branch succeeds.

---

## 3. H5: registries, trusted publishers and secrets

**The rule that makes this easy.** A trusted publisher names an owner, a repo, a **workflow file name**
and, optionally, an **environment**. Stainlex keeps the file names that Stainless generated
(`publish-npm.yml`, `publish-pypi.yml` and so on), and the repo does not move. So existing trusted
publishers **stay valid without any change**. The only thing to re-check is that the environment
matches `codeflow.release_environment`.

**npm.** The npm trusted publisher (GitHub Actions) names the repo owner, the repo, the workflow
`publish-npm.yml`, and optionally an environment that must match `codeflow.release_environment`. The
config is `publish.npm.auth_method: oidc`. The package must already exist on npm. The token alternative
is an `NPM_TOKEN` secret. Granular tokens expire after 90 days. Source:
https://www.stainless.com/docs/sdks/typescript/, retrieved 2026-10-28.

**PyPI.** The PyPI trusted publisher names the owner, the repo, the workflow `publish-pypi.yml`, and an
optional environment matching `codeflow.release_environment`. OIDC needs uv and edition
`python.2025-11-20` or later; the token alternative is `PYPI_TOKEN`. Source:
https://www.stainless.com/docs/sdks/python/, retrieved 2026-10-28.

**The other registries.** These use secrets only, and they carry across unchanged because the secrets
live in the production repo, not at Stainless ([raw 03 §4](../99-method/raw/03-platform-and-workflow.md)):

| Registry | Secrets and variables | Workflow |
|---|---|---|
| JSR | OIDC repo link, or `JSR_TOKEN` | `publish-jsr.yml` |
| Maven Central | `SONATYPE_USERNAME`, `SONATYPE_PASSWORD`, `GPG_SIGNING_KEY`, `GPG_SIGNING_PASSWORD` | publish workflow |
| Go | none; tags only | none |
| RubyGems | `GEM_HOST_API_KEY` | publish workflow |
| NuGet | `NUGET_API_KEY` | publish workflow |
| Packagist | `PACKAGIST_USERNAME`, `PACKAGIST_SAFE_KEY` | publish workflow |
| Terraform Registry | `GPG_SIGNING_KEY`, `GPG_SIGNING_PASSWORD`, plus the HashiCorp registry app | GoReleaser |
| Homebrew (CLI) | `HOMEBREW_TAP_GITHUB_TOKEN`, plus the optional `MACOS_*` notarization secrets | GoReleaser |
| Docker Hub (MCP) | `DOCKERHUB_TOKEN` secret and `DOCKERHUB_USERNAME` variable | publish workflow |

**UNCONFIRMED:** the exact publish-workflow file name for every registry other than npm and PyPI.
`stainlex adopt` reads the names from the repo rather than assuming them, and keeps them.

**Release doctor.** `release-doctor.yml` and `bin/check-release-environment` stay. They check that the
secrets are present before a release PR can merge.

**Verify:**

- `bin/check-release-environment` passes on a release PR;
- the first stainlex release publishes through OIDC with no stored token, or through the existing token
  secret;
- the registry shows the new version with provenance pointing at the customer's repo.

---

## 4. H2, H3, H4: staging repos, config repo and spec sync

- **Staging repos (H2).** Mirror-clone each one before access ends. They can hold custom code and the
  only copy of an open conflict PR ([raw 08 §3](../99-method/raw/08-migration-research.md)). After
  adoption they have no role; stainlex never uses a staging repo ([P8](../01-principles/principles.md)).
  **UNCONFIRMED:** whether `stainless-sdks` repos stay readable after the service stops.
- **Config repo (H3).** Export `stainless.yml` and its history, then commit it beside the spec in the
  API repo. Open Studio branches become git branches of that repo, each built by preview builds.
- **Spec sync (H4).** The hourly URL poll (dashboard Release → OpenAPI spec sync) and the push Action
  (`stainless-api/upload-openapi-spec-action/build@v1` in `stainless-push.yml`, authenticated by the
  App's OIDC or `STAINLESS_API_KEY`) are both removed. Source:
  https://www.stainless.com/docs/sdks/publish/automate-builds/, retrieved 2026-10-28. In their place:
  - **Spec in the customer's repo:** the stainlex CI action builds on every spec PR (preview) and on
    merge (integrate).
  - **Spec only at a URL:** a scheduled workflow fetches it, compares its hash with the last build's,
    and runs `stainlex build` when it changes.

**Verify:** a no-op spec PR produces a preview comment with an SDK diff and installable artefacts; a
merged spec change lands a commit on `generated` and a cherry-pick on `next`.

---

## 5. H6, H7: preview packages and the mock-server spec

**H6.** Stainless branch builds uploaded a tarball to Stainless storage, with an install command on a
`pkg.stainless.com` URL ([raw 08 §3](../99-method/raw/08-migration-research.md)). Those URLs stop
working. Anyone who pinned one, typically an early-access user, must be told to move to a released
version. Stainlex previews are built by the customer's CI ([F40](../02-spec/f40-preview-builds-and-ci.md))
in one of two forms:

- a packed artefact attached to the run, installable from its download URL;
- a prerelease publish under a non-default tag, which needs no new infrastructure because the registry
  credentials are already present.

**H7.** In `.stats.yml`, `openapi_spec_url` points at `storage.googleapis.com/stainless-sdk-openapi-specs/…`.
The generated `scripts/mock` reads a spec URL from the environment or from a local file
([raw 02 §3](../99-method/raw/02-sdk-runtime-and-targets.md)). Stainlex commits the spec into the repo and
regenerates `scripts/mock` to read it. This change is part of the scaffolding drift reviewed once during
[repo adoption](repo-adoption.md). `organization.upload_spec` keeps its meaning as "mock tests need the
spec", applied locally.

**Verify:** `./scripts/mock` and `./scripts/test` pass with networking to Stainless hosts blocked.

---

## 6. H8: the docs site

The Stainless Docs Platform is an Astro site built on the `@stainless-api/docs` package. Its source
repository lives in `stainless-sdks`, and it deploys to `*.stldocs.app`
([raw 03 §6](../99-method/raw/03-platform-and-workflow.md)). The Scalar page (competitor-authored) gives
the same instruction Stainless gave: fork the Astro project and take over its repo, CI, deployment and
domain ([raw 08 §7](../99-method/raw/08-migration-research.md)).

1. **Fork the docs repo into the customer's org** before access ends.
2. **Regenerate SDKJSON with stainlex** ([F45](../02-spec/f45-docs-site.md)) so the API reference tracks
   the new builds.
3. **Deploy to any static host** and move the custom domain. A bare `*.stldocs.app` subdomain cannot be
   kept, so add redirects from the old links wherever the domain allows.
4. **Check the dependency.** **UNCONFIRMED:** whether `@stainless-api/docs` stays published and
   maintained. If it does not, stainlex's docs site replaces it in phase 5.

**Verify:** the forked site builds in the customer's CI, and the API reference lists every method that
`api.md` lists.

---

## 7. H9: hosted MCP

Stainless-hosted MCP servers at `<project>.stlmcp.com` were a paid feature, are marked deprecated, and
were switched on by a Studio toggle rather than by config. Source:
https://www.stainless.com/docs/mcp/remote/, retrieved 2026-10-28. There are two self-hosted
replacements, both already generated from the config:

- **The Docker image,** run with `--transport=http` and a port. It is the only remote option that
  supports the code-execution tool.
- **The Cloudflare Worker,** from `generate_cloudflare_worker`, written to
  `packages/mcp-server/cloudflare-worker`. It acts as its own OAuth server, and
  `oauth_resource_metadata` points MCP clients at the authorization server.

**The URL is user-facing.** Every MCP client configured with a `*.stlmcp.com` URL has to be updated, so
announce the new endpoint.

**Verify:** an MCP client lists the tools from the self-hosted endpoint and completes one authenticated
call.

---

## 8. What stays exactly as it is

- **Published packages and their versions,** along with every user who depends on them.
- **Release history:** tags, GitHub Releases, `CHANGELOG.md`, and the release-please manifest and config
  ([repo adoption §5](repo-adoption.md)).
- **Registry secrets** stored in the production repo, and **trusted publishers**, provided the workflow
  file names and the environment are unchanged.
- **Customer-authored workflows,** which are custom code. lithic-node's `stlc-*` sync workflows are an
  example.
