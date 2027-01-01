---
id: F39
title: Publishing to registries
status: in-progress
area: workflow
phase: 2
depends_on: [F21, F22, F23, F34, F38]
stainless_keys: [targets.typescript.publish.npm, targets.typescript.publish.npm.auth_method, targets.typescript.publish.npm.release_environment, targets.typescript.publish.jsr, targets.typescript.publish.jsr.package_name, targets.typescript.publish.jsr.use_access_token, targets.typescript.publish.jsr.release_environment, targets.python.publish.pypi, targets.python.publish.pypi.auth_method, targets.python.publish.pypi.package_name, targets.python.publish.pypi.release_environment, targets.java.publish.maven, targets.java.publish.maven.group_id, targets.java.publish.maven.artifact_id, targets.java.publish.maven.sonatype_platform, targets.java.publish.maven.sonatype_host, targets.kotlin.publish.maven, targets.kotlin.publish.maven.group_id, targets.kotlin.publish.maven.artifact_id, targets.kotlin.publish.maven.sonatype_platform, targets.kotlin.publish.maven.sonatype_host, targets.ruby.publish.rubygems, targets.php.publish.packagist, targets.csharp.publish.nuget, targets.terraform.publish.hashicorp_registry, targets.cli.publish.homebrew, targets.cli.publish.homebrew.tap_repo, targets.cli.publish.homebrew.homepage, targets.cli.publish.homebrew.description, targets.cli.publish.macos, targets.cli.publish.release_environment, targets.sql.publish.pgxn, targets.typescript.options.mcp_server.publish.docker, "targets.*.publish.github.release_assets", codeflow.publish_packages, codeflow.release_environment, "targets.*.publish.github.release_assets[].name", "targets.*.publish.github.release_assets[].path", targets.node.publish.npm, targets.typescript.options.mcp_server.publish.docker.image_name, targets.typescript.options.mcp_server.publish.docker.registry, targets.typescript.options.mcp_server.publish.docker.release_environment]
open_in_later_phase:
  - criterion: Publishing to a registry with no writer yet
    owner: F24, F25, F26, F27, F28, F29, F33
    reason: maven, rubygems, packagist, nuget, the HashiCorp registry and pgxn raise `Config/NotYetHonoured` until their targets exist
---

# F39 — Publishing to registries

**Area: workflow · Phase 2 (each registry ships with its target) · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature generates the **publish workflows** that push each release to its registry —
npm, JSR, PyPI, Maven Central, RubyGems, Packagist, NuGet, the Terraform Registry, Homebrew, Docker Hub
and PGXN — and the **release doctor** that checks credentials before a release is attempted. Everything
runs in the user's own CI with the user's own credentials ([P8](../01-principles/principles.md)).

**Must do**
- **Trigger.** A publish workflow per registry runs when a release is published ([F38](f38-versioning-and-release.md))
  and can be run by hand. `codeflow.publish_packages: false` generates releases without registry
  publishing.
- **OIDC where the registry supports it, tokens otherwise.** `codeflow.release_environment` names the
  CI environment the publish jobs run in (and that trusted publishers are bound to);
  `publish.<registry>.release_environment` overrides it per registry.
- **Per registry** (keys and secrets from the [config reference](https://www.stainless.com/docs/reference/config/)
  and each target's docs page):

| Registry | Keys | Auth | Notes |
|---|---|---|---|
| npm | `publish.npm` (bool or `{auth_method: access-token\|oidc, release_environment}`) | OIDC trusted publishing (`publish-npm.yml`) or `NPM_TOKEN` | First release is manual: the package must exist before a trusted publisher can be set. Granular tokens expire after 90 days. Dist-tag `latest`, or the pre-release word when a stable version already exists ([TS docs](https://www.stainless.com/docs/sdks/typescript/)) |
| JSR | `publish.jsr` (bool or `{package_name, use_access_token, release_environment}`) | OIDC by default; `JSR_TOKEN` with `use_access_token` | `package_name` is `@scope/name` |
| PyPI | `publish.pypi` (bool or `{auth_method: api-token\|oidc, package_name, release_environment}`) | OIDC (`publish-pypi.yml`) or `PYPI_TOKEN` | OIDC needs uv, so edition `python.2025-11-20` or `use_uv` ([Python docs](https://www.stainless.com/docs/sdks/python/)) |
| Maven Central | `publish.maven.{group_id, artifact_id, sonatype_platform: portal\|ossrh, sonatype_host}` (Java and Kotlin) | `SONATYPE_USERNAME`, `SONATYPE_PASSWORD`, `GPG_SIGNING_KEY`, `GPG_SIGNING_PASSWORD` | `group_id` defaults to `reverse_domain`. The SDK pages give `ossrh` as the `sonatype_platform` default; the config reference gives none (**UNCONFIRMED**) ([Java docs](https://www.stainless.com/docs/sdks/java/)) |
| Go | none | none | The release tag is the publication; the module proxy picks it up ([Go docs](https://www.stainless.com/docs/sdks/go/)) |
| RubyGems | `publish.rubygems` | `GEM_HOST_API_KEY` | One customer repo uses RubyGems trusted publishing instead; generic support **UNCONFIRMED** ([Ruby docs](https://www.stainless.com/docs/sdks/ruby/)) |
| Packagist | `publish.packagist` | `PACKAGIST_USERNAME`, `PACKAGIST_SAFE_KEY` | Repo must be public ([PHP docs](https://www.stainless.com/docs/sdks/php/)) |
| NuGet | `publish.nuget` | `NUGET_API_KEY` | ([C# docs](https://www.stainless.com/docs/sdks/csharp/)) |
| Terraform Registry | `publish.hashicorp_registry` | `GPG_SIGNING_KEY`, `GPG_SIGNING_PASSWORD` (RSA or DSA only) | GoReleaser builds; the registry's own GitHub integration imports the release ([Terraform docs](https://www.stainless.com/docs/terraform/)) |
| Homebrew (CLI) | `publish.homebrew.{tap_repo, homepage, description}`, `publish.macos`, `publish.release_environment` | `HOMEBREW_TAP_GITHUB_TOKEN`; notarisation `MACOS_SIGN_P12`, `MACOS_SIGN_PASSWORD`, `MACOS_NOTARY_KEY`, `MACOS_NOTARY_KEY_ID`, `MACOS_NOTARY_ISSUER_ID` | GoReleaser to GitHub Releases plus a cask in the tap ([CLI docs](https://www.stainless.com/docs/cli/)) |
| Docker (MCP) | `options.mcp_server.publish.docker` (false, an image name, or `{image_name, registry, release_environment}`) | `DOCKERHUB_TOKEN` secret, `DOCKERHUB_USERNAME` variable | Tags: the version, `latest`, and the pre-release word ([MCP Docker](https://www.stainless.com/docs/mcp/docker/)) |
| PGXN | `publish.pgxn` | **UNCONFIRMED** (undocumented) | ([SQL docs](https://www.stainless.com/docs/sdks/sql/)) |

- **Release assets.** `targets.<lang>.publish.github.release_assets` (a path, or `{name, path}`) attaches
  extra files to the forge release.
- **Release doctor.** A `release-doctor` workflow runs `bin/check-release-environment`, which lists every
  missing secret for the token-based registries this SDK publishes to and fails if any is missing.
  Registries on OIDC need no check. The one-check-per-token-registry rule is inferred from generated
  repos (**UNCONFIRMED**) ([anthropic-sdk-python v0.50.0](https://github.com/anthropics/anthropic-sdk-python)).
- **Idempotent publishing.** Re-running a publish for a version already on the registry succeeds without
  re-uploading.

**Hosted Stainless pieces and their replacement** ([P8](../01-principles/principles.md))

| Stainless piece | Stainlex replacement |
|---|---|
| Stainless GitHub App running release automation (`stainless-app[bot]`) | Workflows in the user's repo, run by the user's CI identity |
| `STAINLESS_API_KEY` in release workflows | Not needed |
| Preview packages on `pkg.stainless.com` | CI artefacts ([F40](f40-preview-builds-and-ci.md)) |

Moving trusted publishers and secrets from a Stainless setup is covered in
[publishing handover](../04-migration/publishing-handover.md).

**Stainless behaviour honoured**
- Every key in the front-matter, as above. References:
  [repo and release](../03-stainless-reference/repo-and-release.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).
- Maven, NuGet and Packagist OIDC support in Stainless is **UNCONFIRMED**; stainlex uses tokens for them.
- `release_assets` entries are a path string or `{name, path}`; `targets.node.publish.npm` (boolean
  only) is read as `targets.typescript.publish.npm`; the object form of `publish.docker` is
  `{image_name, registry, release_environment}` ([machine schema](https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json)).

**Out of scope**
- Creating registry accounts, namespaces or signing keys; the generated README walks the owner through it.

**Evidence**
- https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (Stainless's machine config schema, Wayback capture of 2026-05-17), retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/publish/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- Each target docs page linked in the table, retrieved 2026-10-28.
- https://github.com/lithic-com/lithic-node (`publish-npm.yml`, `bin/publish-npm`, tag v0.143.0), retrieved 2026-10-28.
- https://github.com/anthropics/anthropic-sdk-python (tag v0.50.0, `release-doctor.yml`), retrieved 2026-10-28.
- Notes: [raw 06 §15, §19](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 03 §4](../99-method/raw/03-platform-and-workflow.md).

**Acceptance**
1. With `publish.npm: {auth_method: oidc}`, the generated workflow requests `id-token: write`, uses no
   `NPM_TOKEN`, and the release doctor has no npm check.
2. With `publish.pypi: true` and no `PYPI_TOKEN` secret, the release doctor fails and names
   `PYPI_TOKEN`.
3. Publishing `1.2.0-beta.1` to npm when `1.1.0` exists uses dist-tag `beta`; publishing `1.2.0` uses
   `latest`.
4. `codeflow.publish_packages: false` produces a forge release and no registry publish job.
5. No generated workflow references `STAINLESS_API_KEY` or a Stainless endpoint.

---

**Depends on:** [F21](f21-typescript.md), [F22](f22-python.md), [F23](f23-go.md),
[F34](f34-readme-and-repo-scaffolding.md), [F38](f38-versioning-and-release.md)
**Applies:** [P1, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

---

## Update, 2026-11-11: the release doctor, as observed

Source: [release and publish workflows observed](../03-stainless-reference/release-workflow-observed-v1.md) (task 551), read at pinned commits of anthropic-sdk-python `40155da`, isaacus-python `12b6674`, isaacus-typescript `3c85fd3` and hypeman-ts `22f83f9`, retrieved 2026-11-11. The text above is left as written; this section supersedes it where they differ.

**Supported by the pins.** In each repo read, `bin/check-release-environment` collects one error per unset variable and exits 1 when any is missing. The variables it checks are the token the publish step uses (`PYPI_TOKEN` or `NPM_TOKEN`), plus `STAINLESS_API_KEY` in anthropic-sdk-python, which calls the hosted release action (anthropic-sdk-typescript shows the same, but that copy is not hash-checked). So the one-check-per-token-registry rule is observed for PyPI and npm in four repos, and stops being an inference from anthropic-sdk-python v0.50.0 alone.

**OIDC.** In hypeman-ts the doctor script exists with an empty error list, and the publish workflow has `id-token: write` and no token (bot commit `31bca82`). So acceptance 1's "no npm check" is an empty list, not a missing file. The npm dist-tag rule of acceptance 3 is in `bin/publish-npm` (same release page, section 5.4).

**Still UNCONFIRMED.** The rule for any registry other than PyPI and npm (no pinned SDK publishes to them); PyPI by OIDC; idempotent re-publishing (no script checks for an existing version); which of the two doctor trigger shapes (push, or pull request into `main`) is current; and the effect of `codeflow.release_environment` and `codeflow.publish_packages` on any generated file.

## Update, 2026-11-13: npm publishing is written (M6 task 579)

Source: [release and publish workflows observed](../03-stainless-reference/release-workflow-observed-v1.md) §5.2, §5.4 and §6 (task 551). The text above is left as written.

**Honoured.** `targets.typescript.publish.npm` (`true`, `false` or the object form), its `auth_method` and `release_environment`, and `targets.node.publish.npm` as its twin. The TypeScript output carries `.github/workflows/publish-npm.yml` and `bin/publish-npm`. The workflow runs when a release is published and by hand. Under `auth_method: oidc` the job requests `id-token: write` and passes no `NPM_TOKEN`; otherwise, the default `access-token`, it passes `NPM_TOKEN` from the secret of that name and `TypeScript/PublishingWithoutOIDC` (Warning) is raised at the key. `release_environment` becomes the job's `environment`. The actions are pinned by the SHAs of §6. The script's dist-tag is the pre-release word when the last published version is stable, else `latest`, decided at publish time from `npm view` as the observed script does.

**Stainlex's own (UNCONFIRMED).** Skipping a version already on the registry (`npm view <name>@<version>`): §5.4 observes no such check. Publishing from the package root rather than `dist/`, because stainlex's build writes no `dist/package.json`. One publish command (npm 11.6.2, installed beside the SDK) for every package manager. The token is never printed or written to disk: the script turns tracing off around the token block and writes the literal reference `${NPM_TOKEN}` into the npm config, which npm expands when it reads it, where `hy-ts bin/publish-npm:3-6` traces the block and writes the token itself; the script also sets `pipefail`. `release_environment` is written as a quoted YAML string. `contents: read` in token mode, the secret name without an organisation prefix, and pnpm installed by the step `ci.yml` uses rather than `pnpm/action-setup`. `codeflow.release_environment` and `codeflow.publish_packages` are honoured from task 582 (see the update below).

## Update, 2026-11-13: PyPI publishing is written (M6 task 580)

Source: [release and publish workflows observed](../03-stainless-reference/release-workflow-observed-v1.md) §5.2, §5.3 and §6 (task 551): `an-py publish-pypi.yml@40155da`, `is-py publish-pypi.yml@12b6674` and `an-py bin/publish-pypi@40155da`, all bot-only. The text above is left as written.

**Honoured.** `targets.python.publish.pypi` (`true`, `false` or the object form), its `auth_method` and `release_environment`. `publish.pypi.package_name`, the deprecated spelling of `project_name`, stays `Config/NotYetHonoured`: the publish reads the package name from `pyproject.toml`, so the key changes no output here (the migration handles it). The Python output carries `.github/workflows/publish-pypi.yml` and `bin/publish-pypi`. The workflow runs when a release is published and by hand (the `is-py` shape, which F39 describes). One `publish` job on `ubuntu-latest` checks out, installs uv `0.9.13` with `astral-sh/setup-uv` and runs `bash ./bin/publish-pypi`, which builds a clean `dist` and runs `uv publish` (the `an-py` script, §5.3). With `auth_method: api-token`, the default, the step passes `PYPI_TOKEN` from the secret of that name, the release doctor checks it, and `Python/PublishingWithoutOIDC` (Warning, already in F4) is raised at `targets.python.publish.pypi`. `release_environment` becomes the job's `environment`. The actions are pinned by the SHAs of §6.

**uv.** The SDK model resolves `targets.python.options.use_uv`: the config's value, else `true` on `python.2025-11-20` or later, which is now the `pythonUv` edition switch (owned by F22, listed in [F3](f03-editions.md); `use_uv: false` opts out). `auth_method: oidc` on an SDK that does not use uv raises `Publish/OidcRequiresUv` (Error, already in F4) at `targets.python.publish.pypi.auth_method`.

**Stainlex's own (UNCONFIRMED).** PyPI by OIDC is not observed in any pinned SDK (§8). Under `oidc` the job holds `contents: read, id-token: write`, the permission the npm OIDC workflow shows, and passes no token; the script leaves trusted publishing to `uv publish`, which selects it on GitHub Actions when no token is given. The token reaches uv as `UV_PUBLISH_TOKEN` where `an-py bin/publish-pypi:7` passes `--token=$PYPI_TOKEN`: the script turns tracing off around the token block, so it is never printed, never on a command line and never written to disk (the same departure as `bin/publish-npm`); it also sets `pipefail`. `uv publish --check-url` on PyPI's simple index skips files already uploaded, so a re-run succeeds (§8 observes no such check). uv builds and publishes under every edition, where `is-py` runs Rye. `contents: read` in token mode, the secret name without an organisation prefix (`<ORG>_PYPI_TOKEN ||`, unsourced), and `release_environment` written as a quoted YAML string. `codeflow.release_environment` and `codeflow.publish_packages` are honoured from task 582 (see the update below). The Python target has no shipped writer yet, so a build reports `Config/NotYetHonoured` for `targets.python` and writes none of these files until it ships; the publishing findings above are raised regardless, except for a Python target with `skip: true`, which is published nowhere and raises none (the same holds for a skipped TypeScript target and its npm findings).

## Update, 2026-11-13: the release doctor is written (M6 task 582)

Source: [release and publish workflows observed](../03-stainless-reference/release-workflow-observed-v1.md) §5.5 and §6 (task 551): `an-py release-doctor.yml@40155da`, `is-py release-doctor.yml@12b6674` and the `bin/check-release-environment` of `an-py`, `is-py`, `is-ts` and `hy-ts`, all bot-only. The text above is left as written, except that the "stay `Config/NotYetHonoured` (task 582)" sentences of the npm and PyPI updates now point here.

**Honoured.** `codeflow.publish_packages` and `codeflow.release_environment`. `publish_packages: false` publishes to no registry: no publish workflow or script is written, no release doctor is written, and no publishing finding (`TypeScript/PublishingWithoutOIDC`, `Python/PublishingWithoutOIDC`) is raised, as for a skipped target. `release_environment` is the `environment` of a publish job whose registry names none; a registry's own `release_environment` wins. A key of a registry stainlex does not write yet (for example `jsr`) stays `Config/NotYetHonoured`. The SDK model carries both effects, so a registry publisher still reads the model alone.

**Written.** Each target whose package is published gets `.github/workflows/release-doctor.yml` and `bin/check-release-environment`. The workflow is named `Release Doctor` and has one `release_doctor` job on `ubuntu-latest` that checks out, then runs `bash ./bin/check-release-environment` with each checked secret passed from the secret of that name (§5.5). The job runs in the environment of the publish job that reads those secrets: the registry's own `release_environment`, else `codeflow.release_environment` (`an-py release-doctor.yml:12` runs its doctor in `production-release`). It runs on a pull request into `main` and by hand, the `is-py`, `is-ts` and `hy-ts` shape, and only for a manual run or a head branch starting `release-please`. The script collects one error per unset variable, prints a heading and the list, and exits 1; with none it prints a ready message (`an-py bin/check-release-environment:3-25`). The checks are exactly what each publisher's `listDoctorChecks` lists: a token registry adds its token (`NPM_TOKEN`, `PYPI_TOKEN`), an OIDC registry adds none, so under OIDC the script exists with an empty list, as in `hy-ts` (acceptance 1). A target with no publish workflow (publishing off, `skip: true`, or `publish_packages: false`) gets no doctor. Go has none, as in the three Go SDKs read.

**Token safety.** The script tests whether each variable is set and names it in the message; it never prints, traces or writes a value. A sentinel spec runs the real script under bash and asserts the token reaches neither output nor disk.

**Stainlex's own (UNCONFIRMED).** The effect of `codeflow.release_environment` and `codeflow.publish_packages` on any file (§8: no public `stainless.yml`); the choice of the pull-request trigger shape over the push shape (both occur, which is current is UNCONFIRMED); no repository-name condition (the model holds no repository name) and no `next` head branch (Stainless's hosted release branch); the doctor's `environment` follows the publish job's, because a secret held only in a GitHub environment is invisible to a job outside it (no link from a key to the `an-py` line is observed, §8), and an environment with required reviewers makes the doctor's pull-request runs wait for an approval; token registries that name different environments are refused (`ReleaseDoctorEnvironmentConflictException`, exit 2) rather than written as a doctor per environment, a choice with no pinned evidence, since no pinned SDK publishes to two registries; `contents: read`; the message wording, which §5.5 does not record apart from the variable's name; and one doctor per target repository, listing only that target's secrets.

## Update, 2026-11-16: Go publishes by tag (M6 task 581)

Source: [Go modules reference](https://go.dev/ref/mod) ("Mapping versions to commits", `#vcs-version`; "GOPROXY protocol", `#goproxy-protocol`) and [proxy.golang.org](https://proxy.golang.org/), read 2026-11-16. The text above is left as written.

**Written.** Nothing. `GoRegistryPublisher` writes no workflow, no script and no release doctor check: the release tag that F38 creates (task 576) is the publication, as the F39 table says. A Go target therefore has no publish files, and `ReleaseDoctorService` writes a doctor only where a publisher wrote files, so Go gets none, as in the three Go SDKs read.

**Documented Go behaviour.** A version tag of a module at the repository root is named exactly like the version (`v1.2.0`). A module proxy answers `GET $base/$module/@v/list`, `.info`, `.mod` and `.zip`, and a site serving from a fixed file system, including a `file://` URL, can be one. proxy.golang.org may not show a new version at once: with a semantically versioned tag pushed, `go get module@version` makes it available "within one minute", and a version requested before its tag existed can take up to 30 minutes.

**Proved.** A spec tags a scratch SDK repository, builds a `file://` `GOPROXY` from the tag with task 583's helper (`git archive` zip, `.info`, `.mod`, `list`) and has a consumer module `go get` and run it, with `GOSUMDB=off`, `GONOSUMDB=*`, `GOFLAGS=-mod=mod` and `GOTOOLCHAIN=local` pinned.

**UNCONFIRMED.** That proxy.golang.org picks up a tag stainlex pushes as it does one a person pushes: no run against the public proxy is made (no network). A module in a repository subdirectory needs a directory-prefixed tag; the SDK module is the repository root, so that is not handled.

## Update, 2026-11-16: `release_assets` stops raising `Config/NotYetHonoured` (M6-H)

`targets.*.publish.github.release_assets`, with each entry's `name` and `path`, is honoured: the action's `release` mode (task 591) reads each file from the checkout and attaches it to the forge release under its `name`, a bare path under its file name (task 576, [F38](f38-versioning-and-release.md)). The registry keys of targets with no writer (`jsr`, `maven`, `rubygems`, `packagist`, `nuget`, `hashicorp_registry`, `homebrew`, `macos`, `pgxn`, the MCP `docker` image) and `publish.pypi.package_name` still raise it.

## Update, 2026-11-28: status after M6b (M6 task 598)

The front matter moves from `specified` to `in-progress`; what stays open is in `open_in_later_phase`. The text above is left as written.

- **Acceptance 1 to 5 pass.** `test/e2e/m6-f39-publishing.e2e.spec.ts` (task 584, merged `9919be29`) runs `f39-acceptance-1` to `-5`: the OIDC workflow shape (1), the doctor naming `PYPI_TOKEN` on the PyPI reference configuration (2), `bin/publish-npm` against the fake registry for the `beta` and `latest` dist-tags (3), `publish_packages: false` giving a forge release and no publish job (4), and `check-no-hosted-stainless --sdk-output` on every fixture SDK (5).
- **Built, by task.** The npm and PyPI publishers (579, `a55c869c` `bad9b4be`; 580, `128d5981`), Go by tag (581, `ccafae83`) and the release doctor (582). The registry fakes are task 583 (`test/support/fake-npm-registry.mts`, `fake-pypi-index.mts`, `go-proxy-from-tag.mts`): in-process, no new dependency ([stack decisions v4](../07-implementation/stack-decisions-v4.md) S14).
- **Success criterion 7.** `test/e2e/m6-success-criterion-7.e2e.spec.ts` (task 597, merged `449298b4`) takes a spec change through `preview`, `merge`, the release PR, its merge and `bin/publish-npm` from the released tree to a version on the fake npm registry. The Python and Go cases are `it.skipIf` on the writer's `releaseState` and lift by themselves when task 520 promotes the writers.
- **Python and Go.** The PyPI publisher and the Go tag are written and unit-tested, but a Python or Go SDK that `stainlex build` produces is not published end to end until task 520 (the 584 review's carry: F39 acceptance 2 and 5 are re-run against a real Python build then).

## Update, 2026-12-05: Python is shipped (task 520-P)

`PythonWriter.releaseState` is `shipped`, so `stainlex build` writes Python and acceptance 2 and 5 run against a real Python build: `f39-acceptance-2` reads `bin/check-release-environment` from the acme fixture built with `python: { package_name: acme, publish: { pypi: true } }` and finds the doctor naming `PYPI_TOKEN` when it is unset; `f39-acceptance-5` includes that SDK among the trees `check-no-hosted-stainless --sdk-output` checks. The earlier reference-configuration check (`use_uv: true`, TypeScript by OIDC) is replaced by this build, so its `listDoctorChecks` assertion is gone. Success criterion 7's Python case runs end to end against the fake PyPI index. Go stays `preview` until task 472, so its tag publishing and the success criterion 7 Go case are still unrun.

## Update, 2026-12-06: success criterion 7 on adopted fixtures (M7 task 644)

`test/e2e/m7-releases-flow.e2e.spec.ts` runs success criterion 7 against the fakes on one adopted fixture per registry. The text above is left as written.

- **npm: hypeman-ts-22f83f9d** (the adopted TypeScript fixture, task 641's constructed layout; not M6's 597 dry-run fixture) and **PyPI: lumaai-python-6360134a** (adopted under D109; isaacus-python is phase 3, D107). Each leg runs `stainlex adopt --push`, then merges the adoption PR. The spec change is synthetic patch 01, one new endpoint. It goes through the action's `build` mode (`generated`, then `next`). Then the `release` mode opens the release PR on the push to `next`, the PR is merged, and the `release` mode runs on the merged PR, which tags it and creates the release. Everything runs on the scripted GitHub API. Last, the released tree's own `bin/publish-npm` and `bin/publish-pypi` run against the fake npm registry and the fake PyPI index. The fakes serve `@onkernel/hypeman` 0.2.3 and lumaai 1.18.3 (wheel and sdist). Each is a patch: the `build` mode commits the spec change as `chore: update generated SDK`, and the lone adoption commit is a patch (repo adoption §5).
- **The PyPI leg's adaptations (labelled).** The script's bytes run unchanged, but a `uv` shim on `PATH` swaps the hard-coded check index `https://pypi.org/simple/` and adds `--publish-url`, both pointing at the fake. uv runs offline from the seeded wheelhouse. `UV_PYTHON=3.9` is set because the tree's `.python-version` pins 3.9.18, which the seeded cache does not hold.
- **Go: hypeman-go-0.21.0, on the closest honest path (labelled).** The Go writer is still `preview` (task 472), so `adopt` writes no T1 and the `build` mode writes no Go tree, and so no release PR follows. The leg builds hypeman-go at the same spec change through the preview route of the Go parity proof. It tags the build `v0.21.1`, a constructed tag: the next patch after the pinned manifest's 0.21.0. M6's Go harness (`addGoModuleFromTag`, the proxy directory served over loopback HTTP by `startFakeGoProxy`) then serves the tag, and the real `go mod download` resolves `github.com/kernel/hypeman-go@v0.21.1` through it. **Open (owner: task 472, promote the Go writer):** the full Go path. It is the only blocker: hypeman-go's release files (manifest 0.21.0, config, CHANGELOG) are already pinned (M6 task 551). Once 472 lands, the leg moves to the adopted-fixture flow the npm and PyPI legs run.
- **No request beyond localhost, as far as the sentinel sees.** An egress sentinel (`test/support/egress-sentinel.mts`) watches two things:
  - the test process's own sockets (and so `http`, `https`, `tls` and `fetch`), through the `net.client.socket` diagnostics channel;
  - every child that inherits the environment (npm, uv, go), whose `HTTP(S)_PROXY` points at a recording proxy that forwards nothing.

  Two positive controls run first, and neither sends anything off the machine. A child fetch of `example.invalid` proves the proxy records a child's request. A socket naming `egress-control.invalid`, whose lookup is answered locally with `0.0.0.0`, proves the process watch records a non-loopback host and address. The test asserts that nothing else was recorded. **Not watched:** the children the process runner starts with an isolated environment, which get neither the proxy variables nor a watch. These are the repository's git commands (local paths and a local bare mirror) and the merge vet's checkers (tsc, pyright).
- **Found (not fixed here).** The released lumaai tree's `src/lumaai/_version.py` keeps `0.1.0-alpha.1` while `pyproject.toml` is 1.18.3, because the release PR does not bump that `extra-files` entry. UNCONFIRMED cause, since this run did not capture the release diagnostics: the generated file carries no `x-release-please-version` marker (the `Release/ExtraFileNotUpdated` gap task 641 observed). The likely fix is the marker, added on the lumaai release-continuation branch (`3da98bb0`).

## Update, 2026-12-06: Go is shipped (task 520-G)

`GoWriter.releaseState` is `shipped`, so success criterion 7's Go case (`m6-success-criterion-7.e2e.spec.ts`) runs end to end: the spec change goes through `preview`, `merge`, the release PR (`release: 1.2.4`), its merge and the tag `v1.2.4`, and the released tree's module is served by M6's Go proxy fake. The case's release config now lists `internal/version.go` as an extra file, as hypeman-go's pinned `release-please-config.json` does (H@8dd4897), and the check reads the released tree's `PackageVersion` (1.2.4, bumped through its `x-release-please-version` marker) against the proxy's newest version less its `v`. Without that extra file the release PR leaves `PackageVersion` at `0.1.0-alpha.1` (observed). The task 644 Go leg on hypeman-go stays the labelled stand-in; why, and what a probe reached, is the [F46](f46-stainless-migration.md) note of this date.

## Update, 2026-12-06: success criterion 7's Go leg is the full path (task go-regens)

hypeman-go-0.21.0 is now an adoption fixture ([F46](f46-stainless-migration.md) note of this date), so task 644's Go leg in `m7-releases-flow.e2e.spec.ts` runs the same flow as the npm and PyPI legs: `adopt --push`, the adoption PR's merge, the spec change (synthetic patch 01) through the `build` mode, the release PR `release: 0.22.0`, its merge, and the `release` mode's tag `v0.22.0`. Go publishes by tag, so `publishToGoProxyFake` now takes the clone at that tag. It puts the tag into M6's Go proxy directory (`addGoModuleFromTag`, served over loopback by `startFakeGoProxy`), and the real `go mod download` resolves `github.com/kernel/hypeman-go@v0.22.0`. The released tree's `internal/version.go` carries `PackageVersion = "0.22.0"`, and its `health.go` names the new path. The preview build route, the constructed tag `v0.21.1` and the stand-in labels are removed. Result: 4/4, with no egress beyond localhost.

## Update, 2026-12-26: the CLI publishes with GoReleaser (M10 tasks 820 to 822, D207, R62)

**Written.** Every CLI gets `.goreleaser.yml`, `.github/workflows/publish-release.yml` and the release doctor, unless `codeflow.publish_packages: false`. The CLI writer writes `.github/workflows/ci.yml` in every case; its `build` job builds what a release builds, with no `scripts/bootstrap` before it. The files follow GoReleaser's own documentation (https://goreleaser.com/customization/, retrieved 2026-12-26), not a generated CLI.

- **The release.** stainlex pushes the tag and creates the release with its notes (F38). The tag starts `publish-release.yml`, whose GoReleaser adds the archives for macOS, Linux and Windows and the Linux packages, and keeps the notes. The action uploads none of them. The job may write to the repository's contents and nothing else.
- **Homebrew and macOS.** `publish.homebrew` adds the cask and `HOMEBREW_TAP_GITHUB_TOKEN`; `publish.macos` adds signing and notarisation and the five `MACOS_*` secrets. Without its key, nothing goes to a third party. Only `publish.homebrew` raises the Note `CLI/HomebrewNotSigned`, because macOS blocks a program that is not signed. The doctor names each secret that is missing. A `tap_repo` that is not `owner/repository` is `CLI/HomebrewTapInvalid`.
- **`release_environment`** (`targets.cli.publish`, else `codeflow`) is the environment of the release job and of the doctor. The release job runs on a tag, so the environment's rules must allow `v*`.
- **The first release.** [Release a CLI](../../docs/cli/guides/release-a-cli.md) lists what a person sets up. The CLI's doctor also checks `release-please-config.json`, the `next` branch, `production_repo` and `STAINLEX_RELEASE_TOKEN`.

**Stainlex's own (UNCONFIRMED).** The list of processors; the packages' maintainer (`organization.contact`, else its name); the object form of `publish.macos`, read as `true`; the pinned GoReleaser version. The CLI target ships since task 831, so the keys are honoured.

## Update, 2026-12-26: npm publishes the SDK and its MCP server (M9 tasks 757 and 758, R81, R85)

**For every TypeScript SDK (R81, R89).**

- **`package.json` names no `publishConfig` and no `repository`.** A field there could open a package that is private on npm, or take the place of a user's own. `bin/publish-npm` decides at each publish, and what a user wrote wins.
- **A new package is published publicly.** npm publishes a new scoped package privately otherwise ([npm](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages), read 2026-12-26). The script passes `--access public` only with a token, when npm answers E404 for the name. It names no level for a package npm has, for an empty answer, beside a `publishConfig` of the user's own, or when their npm config names one. So a private package stays private.
- **`repository`** is the publishing repository when `package.json` names none. Trusted publishing compares the two ([npm](https://docs.npmjs.com/trusted-publishers), read 2026-12-26).
- **Node 24** is set up in `publish-npm.yml`, `ci.yml` and `detect-breaking-changes.yml`, from the constant `npmWorkflowNodeVersion`. `@stoplight/prism-cli` 5.16.0 asks for 24.18 and Yarn 1 refuses to install without it; npm asks for 22.14 for trusted publishing. What an SDK supports does not change.

**The MCP server.**

- `publish-npm.yml` publishes the SDK, then the server. A second run publishes only what is missing, also when only the SDK's `publishConfig` names the registry. (An SDK without a server keeps the script of 0.3.1: with such a `publishConfig`, its second run asks the registry of the npm config, publishes again and fails.) A second job attaches the MCPB bundle to the release; GitHub refuses that when the repository has immutable releases on, and the script says so.
- **One version.** The release PR moves the server's `package.json`, `manifest.json` and, when there is one, both versions in `server.json`. The build then takes the SDK's version for the server and the bundle whatever those files say, so a release made by release-please alone is right too.
- **The registry (R94).** The server goes where the SDK goes. npm itself says where, in a dry run, so every `.npmrc` and `publishConfig` counts. The server is published from the SDK's root, where npm reads the root's `.npmrc`; that file, which can hold a token, is never copied to the folder that is packed.
- **Visibility (R85, R94).** A new server gets the level its SDK has or will get: from the SDK's `publishConfig` or the npm config, else public for a new SDK, else what the registry answers. When it answers nothing, the release stops before it publishes anything. A user's own level for the server wins, and a server the registry has keeps its level, whatever level the npm config names (`--no-access`). The registry is asked once about each package: a version, E404, or anything else, which stops the release before it publishes.
- **Left out (R94).** When the dry run does not name one registry for both, when the server's own `publishConfig.access` is neither `public` nor `restricted`, when the server would be private and has no scope, or when trusted publishing is used, the registry does not show the server and its own `publishConfig.access` names no level, the script says so first, publishes the SDK and exits 0.
- **The release doctor** checks both npm packages, and names the folder, the permission and the two days of a new trusted publisher.

**The Docker image** (`mcp_server.publish.docker`).

- `docker-mcp.yml` logs in with the variable `DOCKERHUB_USERNAME` and the secret `DOCKERHUB_TOKEN`, for any registry, and the doctor checks both. The image follows `codeflow.publish_packages` and `codeflow.release_environment`, as npm does.
- `bin/docker-tags` gives a stable version `1.2.3`, `1.2`, `1` and `latest`, each only when no newer version has it, and a prerelease its version and its channel. When the registry's answer is not a list of tags, the job fails rather than guess.
- An image name that no registry takes (capitals, a tag, a registry in front) is found when the SDK is built: a Warning names the key, and only the Docker files are left out (R93). So is a `release_environment` that differs from npm's when npm uses a token, because the release doctor runs in one environment (R94).
- The bundle and the image hold the versions the SDK's lockfile chose (`scripts/lock-installed.cjs`).

### Moving the base images

`dockerBaseImages` (`packages/targets/typescript/src/constants/docker-base-images.constant.ts`) pins each base by digest, so no security fix of a base reaches an SDK by itself. Move them with every stainlex release:

1. Run `docker buildx imagetools inspect node:24-alpine`, and the same for `alpine:<version>` and `denoland/deno:alpine-<version>`. Take the `Digest` at the top, which is the one for every processor.
2. When `mcpDenoVersions.installed` moves, move Deno's tag with it. A spec fails otherwise.
3. Run `STAINLEX_MCP_DOCKER=1 pnpm test:e2e mcp-docker`, which CI's `mcp-docker` shard runs too.

**Stainlex's own (UNCONFIRMED).** The scripts' names, the Docker tags and the visibility rule.

## Update, 2027-01-01: every line examined, and JSR written

Each line this page owns has a test now, in the [proof of F39 and F41](../07-implementation/phase-2/f39-f41-proof-v1.md), which also says what is
not proved: no real registry was asked. The notes above are left as written; this one corrects them.

- **JSR was ours.** The notes of 2026-11-16 and the open list put it with the languages that have no writer, but it belongs to the TypeScript
  target. `targets.typescript.publish.jsr`, its three keys and `targets.node.publish.jsr` are honoured: `jsr.json`, `bin/publish-jsr` and
  `publish-jsr.yml`, OIDC by default, `JSR_TOKEN` with `use_access_token`. A name that JSR does not take is `Publish/JsrPackageNameInvalid`.
  The MCP server goes to npm alone. The shape of the files is stainlex's own, UNCONFIRMED: no pinned SDK publishes to JSR.
- **The open list** no longer names Homebrew, macOS and the MCP Docker image, which ship since 2026-12-26.
- **`publish.pypi.package_name`** is read where `project_name` is absent, and raises Stainless's `Python/PyPiPackageNameDeprecated` (Warning).
- **The CLI's `publish-release.yml`** can be started by hand as well, on a version's tag alone.
- **"The generated README walks the owner through it"** (Out of scope) is not so: no generated file does. The guides are
  [release a CLI](../../docs/cli/guides/release-a-cli.md), [the MCP server](../../docs/targets/mcp-server.md) and the
  [FAQ](../../docs/cli/faq.md).
- **Tests:** `m6-publishing-every-target` (every registry on one config: the triggers, `f39-acceptance-4` and `-5`, a second publish to
  PyPI), `m6-f39-publishing-jsr` (the real Deno against a local JSR), and a second npm publish in `m6-f39-publishing`.
