---
title: The proof of F39 and F41 (v1) — publishing and breaking changes
version: 1
status: draft 2027-01-01
milestone: after M6
---

# The proof of F39 and F41 (v1)

Stainlex is an open-source SDK generator. [F39](../../02-spec/f39-publishing.md) publishes each release of an SDK to its registry, and
[F41](../../02-spec/f41-breaking-change-detection.md) tells an SDK's owner whether a new build breaks the code of their users. Both pages
were `in-progress`, and their open lists named only other features. This page says, for every line the two pages own, which test proves it,
what was not true, and what is still not proved.

It was written by an AI agent on 2027-01-01, and automated tests check it. No person has reviewed it. Nothing was published anywhere:
each registry is a stand-in on the same machine, and no test signs in.

Letters: **E** `test/e2e/`, **R** `packages/release/src/services/`, **M** `packages/sdk-model/src/services/`, **S**
`packages/surface/src/services/`, **A** `packages/artefacts/src/services/`, **C** `apps/cli/src/services/`, **X** `apps/action/src/services/`.

## 1. What the examination found

| # | Found | Now |
|---|---|---|
| 1 | **Publishing to JSR was missing, and it was F39's own.** The open list gave it to languages that are not written. JSR belongs to the TypeScript target, which ships | Written (§2) |
| 2 | The open list named Homebrew, macOS and the Docker image of the MCP server as not written. They ship since 2026-12-26 | Struck |
| 3 | **The breaking-change workflow could never pass on a Python SDK that uses Rye,** which is the default before edition `python.2025-11-20`. It ran `uv run python -m pyright`, and uv does not read the dependencies Rye keeps, so there was no pyright | It sets up and runs Rye there |
| 4 | **A Go SDK never got the breaking-change workflow.** F41 said since 2026-11-11 that it did. The Go writer left it out, and each build warned of that, with the key on or off | It gets the workflow and its script |
| 5 | **A renamed Go type was reported as one type removed and another added,** never as a rename with both names, because a Go response struct names itself in its metadata (`JSON accountJSON`). A type of any language with a member of its own type had the same | Paired as a rename |
| 6 | **The compile check of a broken Python SDK had never run end to end.** The case of `m6-f41-readers` skips without a pyright in one certain Python, and nothing installs it, on GitHub either | `m6-f41-breaking-python-go` runs it with the seeded pyright |
| 7 | The CLI's publish workflow could not be started by hand, as F39 asks of each | It can, on a version's tag alone |
| 8 | `publish.pypi.package_name` raised `Config/NotYetHonoured` and was not read, though the key map says it is a rename | Read where `project_name` is absent, with Stainless's own Warning `Python/PyPiPackageNameDeprecated` |
| 9 | A changed timeout or retry default was missing from `stainlex diff` and from the release PR, and the preview comment gave no values | One line in all three: `changed default client.timeoutMs: 60000 to 30000` ([D273](../../06-decisions/decision-log-phase-2-close.md)) |

## 2. JSR

`targets.typescript.publish.jsr` is `true`, `false` or `{package_name, use_access_token, release_environment}`, and `targets.node` is its twin.
The SDK gets `jsr.json`, `bin/publish-jsr` and `.github/workflows/publish-jsr.yml`.

- **What goes to JSR** is the TypeScript source, which JSR asks for, with the README, the licence and the changelog. Nothing is built.
- **How:** `deno publish`, at the version of Deno that a generated MCP server installs. The version comes from `package.json`, so a release
  still changes one file; the script writes it into `jsr.json`, where JSR compares it. Deno writes the missing file extensions into the imports it uploads.
- **Login:** OIDC unless `use_access_token: true`, which reads the secret `JSR_TOKEN`. The release doctor checks it.
- **The name** is `package_name`, else the npm name. JSR takes no name without a scope: `Publish/JsrPackageNameInvalid` (Error) names the
  key, and nothing for JSR is written.
- **The MCP server** goes to npm alone.

Sources: [JSR on publishing](https://jsr.io/docs/publishing-packages), [its config file](https://jsr.io/docs/package-configuration),
[scopes](https://jsr.io/docs/scopes) and [packages](https://jsr.io/docs/packages), read 2027-01-01. No pinned Stainless SDK publishes to JSR,
so the shape of the files is stainlex's own, UNCONFIRMED. So are the names `publish-jsr.yml`, `bin/publish-jsr` and the diagnostic, which
wait for the maintainer's word.

## 3. F39, line by line

| Line | Test | Result |
|---|---|---|
| Acceptance 1: npm by OIDC | E `m6-f39-publishing`: `f39-acceptance-1`; R `npm.registry-publisher.spec.ts`: `under OIDC, requests id-token: write and passes no NPM_TOKEN` | Proved |
| Acceptance 2: the doctor names `PYPI_TOKEN` | E: `f39-acceptance-2`; R `release-doctor.script.spec.ts`: `with PYPI_TOKEN unset, fails naming PYPI_TOKEN` | Proved |
| Acceptance 3: dist-tags `beta` and `latest` | E: `f39-acceptance-3`, with the real npm against a local registry | Proved |
| Acceptance 4: `publish_packages: false` | E: `f39-acceptance-4`; E `m6-publishing-every-target`: `f39-acceptance-4`, on TypeScript with its MCP server, Python, Go and the CLI | Proved |
| Acceptance 5: no hosted Stainless name | E: `f39-acceptance-5`, in both files; the second reads every workflow of the four targets | Proved |
| A workflow for each registry, at a release and by hand | E `m6-publishing-every-target`: `the %s workflow %s runs when a release is published, and by hand`, for npm, JSR, Docker, PyPI and the CLI | Proved. The CLI starts on the version's tag, which is pushed with its release |
| OIDC or a token; the environment of each registry, else `codeflow`'s | R `npm`, `pypi`, `jsr.registry-publisher.spec.ts`; `packages/core` `target-build.publishing.spec.ts`; M `target-*-publishing-model.acceptance.spec.ts` | Proved |
| npm and its MCP server | E `m6-f39-publishing-mcp`; R `npm.registry-publisher.script.spec.ts` | Proved against local registries |
| JSR | E `m6-f39-publishing-jsr`: the real Deno against a local JSR; M `target-jsr-publishing-model.acceptance.spec.ts` | Proved with a token. OIDC by the workflow's text alone |
| PyPI | E `m7-releases-flow`: `PyPI index lists the new file`; R `pypi.registry-publisher.script.spec.ts` | Proved against a local index |
| Go, by tag | `test/support/go-publish-by-tag.spec.ts`; E `m7-releases-flow`: `GOPROXY resolves the released version` | Proved against a local proxy |
| The CLI, Homebrew and macOS | R `goreleaser.registry-publisher.spec.ts` and `goreleaser-hooks.process.spec.ts` | The files, the secrets and GoReleaser's hooks. **GoReleaser itself never ran here** |
| The Docker image | `packages/targets/typescript` `mcp-docker-files.service.spec.ts`; E `mcp-docker`, which GitHub runs | Proved but for the push |
| Release assets | R `release-publication.service.spec.ts`; X `release-mode.service.spec.ts`: `tags and releases a merged release PR once, with the pre-release flag and assets from the config` | Proved on a scripted GitHub |
| The release doctor | R `release-doctor.service.spec.ts`, `release-doctor.script.spec.ts` | Proved |
| A second publish of a version succeeds and uploads nothing | npm: E `m6-f39-publishing`: `uploads nothing and succeeds when a version is published a second time`. PyPI: E `m6-publishing-every-target`. JSR: E `m6-f39-publishing-jsr`. Docker: `says whether the version has an image` | Proved. The CLI's files on a GitHub release are replaced by the same files instead |

## 4. F41, line by line

Since 2027-01-01 acceptance 1 to 5 run on Python and Go as well: E `m6-f41-breaking-python-go`, each under its own name.

| Line | Test | Result |
|---|---|---|
| Acceptance 1: a renamed model, in both checks | `f41-acceptance-1`: E `m6-f41-breaking` (TypeScript) and `m6-f41-breaking-python-go` | Proved |
| Acceptance 2: an optional parameter | `f41-acceptance-2`, in both | Proved |
| Acceptance 3: `release: 2.0.0` from `1.3.0` | `f41-acceptance-3`: E `m6-f38-release` and `m6-f41-breaking-python-go`; X `release-mode.service.spec.ts`: `detects a TypeScript target's break end to end` | Proved |
| Acceptance 4: offline, and the same as in CI | `f41-acceptance-4`: E in both; X `preview-mode.service.spec.ts`, byte for byte. In `m6-f41-breaking-python-go` a proxy records what stainlex, uv and Go ask beyond the machine: nothing | Proved. The type checker runs without that proxy, so it is not watched |
| Acceptance 5: an acknowledged break | `f41-acceptance-5`: E in both, and `m6-f38-release` for the release notes | Proved. The notes on TypeScript only: they are made from the list of breaks, whatever the language |
| `codeflow.detect_breaking_changes` | A `breaking-change-workflow.service.spec.ts` | Proved |
| The baseline: the tag, else the release branch | `packages/repo` `git-repository.service.spec.ts`: `takes the breaking-change-baseline tag before a newer release branch` | Proved |
| The compile check of each language | S `baseline-compile-check.service.spec.ts`; E as acceptance 1 | Proved. Python is checked by pyright alone: mypy leaves the tests out in Stainless's SDKs as in ours |
| The surface diff and its verdicts | S `surface-diff.service.spec.ts`, `*.compatibility-rules.spec.ts`, `position-policy.spec.ts`; E `m18-breaking-parity` | Proved |
| A changed default, named and no break (D273) | C `cli-program.diff.spec.ts`: `names a changed default, which the surface cannot show, and does not fail for it`; X `preview-comment-renderer.service.spec.ts`: `shows a changed default on its own line, with both values`; R `release-pull-request.service.spec.ts`: `lists a changed default on its own line, summed up over the commits, and never raises the version for it` | Proved |
| The preview comment, the release PR, `stainlex diff` | X `preview-comment-renderer.service.spec.ts`; acceptance 3; acceptance 4 | Proved |
| The generated workflow | A, as above; E `m6-f41-breaking-python-go`: `the script of the generated workflow, with nothing of GitHub, fails on the renamed model and passes on the added parameter` | Its script is proved in the three languages with no `GITHUB_` variable set, with a stand-in for Rye. The workflow around it is GitHub's (D273) |

## 5. Does each test fail when the behaviour breaks?

On 2027-01-01 each behaviour below was broken in the source, one at a time, and the spec was run. Every one turned red. The source was put
back after each.

| Broken on purpose | What failed |
|---|---|
| F39-1: npm by OIDC treated as by token | `under OIDC, requests id-token: write and passes no NPM_TOKEN` |
| F39-2: PyPI asks the doctor for nothing | `with PYPI_TOKEN unset, fails naming PYPI_TOKEN`, and two more |
| F39-3: every version is tagged `latest` | `publishes 1.0.0 as latest, then 1.1.0-beta.1 as beta once the stable version exists` |
| F39-4: `publish_packages: false` not read | `codeflow.publish_packages: false writes no publish job and no doctor` |
| F39-5: `STAINLESS_API_KEY` in a workflow | `pins every action by a full commit SHA and names no hosted Stainless piece` |
| npm publishes a version it has | `skips a version already on the registry and succeeds, publishing nothing` |
| PyPI is not asked what it has | `under OIDC, builds a clean dist and publishes through uv with no token`, and one more |
| `codeflow.release_environment` not read | `codeflow.release_environment is the environment of the publish job`, and one more |
| The CLI's workflow has no start by hand | `runs on a version tag, also by hand, and never on a branch` |
| The doctor does not ask for Docker's login | `checks the variable and the secret, each from where the workflow reads it`, and one more |
| JSR takes any name; JSR by OIDC treated as by token | The five refused names; `under OIDC, requests id-token: write and passes no JSR_TOKEN` |
| F41-1: a type that names itself does not pair | `pairs a renamed type that names itself in …`, both cases |
| F41-1: a failed baseline test has another code | `groups failures per file` |
| F41-2: an optional parameter is a break | `judges an optional keyword additive and a required one breaking` |
| F41-3: a break raises the minor version | `marks every commit breaking when a break was detected`, and five more |
| F41-5: an acknowledged break is not listed | `an acknowledged break does not fail the check and is listed with its reason` |
| `detect_breaking_changes: false` read as on | `writes neither file when the key is false` |
| The script restores no test | `the script fails on a broken old test and passes on an added method`, and two more |
| The baseline tag has another name | `takes the breaking-change-baseline tag before a newer release branch` |
| A changed default is not printed | `names a changed default, which the surface cannot show` |

Not broken on purpose: F41-4, which compares the bytes of two runs with a committed file.

## 6. Not proved

- **No real registry was asked.** That npm, PyPI, JSR, Docker Hub and Homebrew behave as the stand-ins do is not shown here, nor is the
  exchange of an OIDC token with any of them. JSR's OIDC also asks Sigstore, so its stand-in does not serve it.
- **GitLab.** The [guide](../../../docs/cli/guides/breaking-changes-in-ci.md) has a job for GitLab CI that calls the same script. It was not run on
  GitLab.
- **The release PR knows a changed default only from the commit's message.** A person who rewrites that message in the preview comment
  can take the line away.
- **Java, Kotlin, Ruby, PHP, C#, Terraform and SQL** have no target yet, and the Studio (F43) is not built. Ruling M74 gives those lines to
  their own pages.
