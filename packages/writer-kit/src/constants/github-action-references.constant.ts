/**
 * The GitHub Actions a generated workflow uses, declared once for every workflow writer.
 *
 * @remarks
 * Two observations give two forms, and each workflow follows its own:
 * - **Observed tags.** The breaking-change workflow carries the floating tags its observed files
 *   carry (task 531, `breaking-change-observed-v1`, section 2); those files hold no SHA.
 * - **Pinned SHAs.** The publish workflows pin each action by the commit its observed tag resolved
 *   to on 2026-11-11 (task 551, `release-workflow-observed-v1`, §6). The tag follows as a comment.
 *
 * The SDK's own `ci.yml` (F34) keeps its `@v4` tags in `sdk-repository-files.constant.ts`.
 */

/**
 * `actions/checkout` at tag `v6`, as the breaking-change workflow is observed
 * (`an-py .github/workflows/detect-breaking-changes.yml:18@40155da`, `an-go ...:18@80df704`).
 * UNCONFIRMED for TypeScript: `an-ts` carries `@v6` only from a release squash, and its
 * bot-authored origin has `@v4` (task 531, section 1).
 */
export const observedCheckoutActionReference = 'actions/checkout@v6';

/**
 * `actions/setup-node` at tag `v3`, as the TypeScript breaking-change job is observed
 * (`an-ts .github/workflows/detect-breaking-changes.yml:24@4368602`, task 531).
 */
export const observedSetupNodeActionReference = 'actions/setup-node@v3';

/**
 * `actions/setup-go` at tag `v5`, reading Go from `go.mod`, as the Go breaking-change workflow is
 * observed (`an-go .github/workflows/detect-breaking-changes.yml:24-26@80df704`, task 531). The Go
 * SDK's own `ci.yml` pins the action by commit instead ({@link observedCiSetupGoActionReference}).
 */
export const observedSetupGoActionReference = 'actions/setup-go@v5';

/**
 * `actions/checkout` pinned by commit, tag `v6.0.2`, as the SDKs' own `ci.yml` files carry it: Python's
 * (`L .github/workflows/ci.yml:24@a345491`) and Go's (`O .github/workflows/ci.yml:56@f279718`,
 * the same in H@8dd4897; go-output-observed-v1-21).
 */
export const observedCiCheckoutActionReference =
  'actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd # v6.0.2';

/**
 * `actions/setup-go` pinned by commit, tag `v5.6.0`, as the Go SDK's own `ci.yml` carries it
 * (`O .github/workflows/ci.yml:59@f279718`, the same in H@8dd4897; go-output-observed-v1-21).
 */
export const observedCiSetupGoActionReference =
  'actions/setup-go@40f1582b2485089dde7abd97c1529aa768e1baff # v5.6.0';

/**
 * `actions/checkout`, pinned by the commit tag `v6` resolved to on 2026-11-11 (release workflow
 * observed, §6). The tag is itself UNCONFIRMED as Stainless-origin (§1: it arrived in release
 * squashes; the bot-authored earlier shape is `@v4`).
 */
export const pinnedCheckoutActionReference =
  'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6';

/**
 * `actions/setup-node`, pinned by the commit tag `v3` resolved to on 2026-11-11 (release workflow
 * observed, §6): the tag of the bot-only `is-ts` and `hy-ts` publish workflows.
 */
export const pinnedSetupNodeActionReference =
  'actions/setup-node@3235b876344d2a9aa001b8d1453c930bba69e610 # v3';

/**
 * The Node every generated workflow sets up to install or publish npm packages, as `node-version` takes it.
 *
 * @remarks
 * Not the oldest Node a generated SDK supports. The SDK's `@stoplight/prism-cli` asks for Node 24.18, and Yarn 1 refuses to install
 * a package on another version than it asks for; npm asks for "Node version 22.14.0 or higher" for trusted publishing,
 * and its example sets up 24 (https://docs.npmjs.com/trusted-publishers, read 2026-12-26). The workflows
 * observed in Stainless SDKs set up 20.
 */
export const npmWorkflowNodeVersion = '24';

/**
 * `astral-sh/setup-uv`, pinned by the commit tag `v5` resolved to on 2026-11-11 (release workflow
 * observed, §6): the tag of the bot-only `an-py publish-pypi.yml:17-19@40155da`, which passes
 * `version: '0.9.13'` (`pypiPublishUvVersion` in `release`).
 */
export const pinnedSetupUvActionReference =
  'astral-sh/setup-uv@d4b2f3b6ecc6e67c4457f6d3e41ec42d3d0fcb86 # v5';

/**
 * `astral-sh/setup-uv` as stainlex's own CI pins it to install the toolchain the Python surface
 * reader is verified against (`.github/actions/setup-toolchains/action.yml`, M4 design §CI): the
 * release workflow installs the same uv for release mode's break detection (M6 task 591).
 */
export const pinnedSurfaceReaderSetupUvActionReference =
  'astral-sh/setup-uv@68559e99cc807c1eb7e9238fd43a15bba460eec2 # v10.3.3';

/** The uv version stainlex's CI installs with {@link pinnedSurfaceReaderSetupUvActionReference}. */
export const surfaceReaderUvVersion = '0.10.2';

/**
 * `actions/setup-go` as stainlex's own CI pins it to install the Go the Go surface reader is
 * verified against (`.github/actions/setup-toolchains/action.yml`): the release workflow installs
 * the same for release mode's break detection (M6 task 591).
 */
export const pinnedSurfaceReaderSetupGoActionReference =
  'actions/setup-go@b7ad1dad31e06c5925ef5d2fc7ad053ef454303e # v7.0.0';

/**
 * `actions/upload-artifact`, pinned by the commit of tag `v7.0.2`, read from the action's repository on 2026-12-26 (M9
 * task 757): what hands a release asset from the job that builds it to the job that may write to the release.
 */
export const pinnedUploadArtifactActionReference =
  'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2';

/** `actions/download-artifact`, pinned as {@link pinnedUploadArtifactActionReference} is, tag `v8.0.2`. */
export const pinnedDownloadArtifactActionReference =
  'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2';

/**
 * `docker/login-action`, pinned by the commit of tag `v4.8.0`, read from the action's repository on 2026-12-26 (M9 task
 * 758), as the two below are: what the workflow of an MCP server's Docker image uses. The versions are stainlex's own
 * choice.
 */
export const pinnedDockerLoginActionReference =
  'docker/login-action@8aa5831fb8d48d8f76594c7ddde61ae58019f550 # v4.8.0';

/** `docker/setup-buildx-action`, pinned as {@link pinnedDockerLoginActionReference} is, tag `v4.4.1`. */
export const pinnedSetupBuildxActionReference =
  'docker/setup-buildx-action@f87e5991a6d7451dcb8d9637bfbc97413f497069 # v4.4.1';

/** `docker/build-push-action`, pinned as {@link pinnedDockerLoginActionReference} is, tag `v7.4.0`. */
export const pinnedDockerBuildPushActionReference =
  'docker/build-push-action@c3c9e263c25d99ce0380d002d59b67737d91b0dc # v7.4.0';

/**
 * `goreleaser/goreleaser-action`, pinned by the commit of tag `v7.2.3`, read from the action's repository on 2026-12-26
 * (M10 task 821): what a generated CLI's workflows run GoReleaser with. The version is stainlex's own choice.
 */
export const pinnedGoreleaserActionReference =
  'goreleaser/goreleaser-action@f06c13b6b1a9625abc9e6e439d9c05a8f2190e94 # v7.2.3';
