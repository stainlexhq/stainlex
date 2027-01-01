---
id: F40
title: Preview builds, config branches and CI
status: in-progress
area: workflow
phase: 2
depends_on: [F4, F37, F38, F41, F42]
stainless_keys: []
open_in_later_phase:
  - criterion: Studio links in the preview comment
    owner: F43
    reason: the Studio is phase 3
---

# F40 — Preview builds, config branches and CI

**Area: workflow · Phase 2 · Stainless parity: full · Unlimited preview builds free in stainlex (P10)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature shows an API team **what a spec change does to every SDK before it merges**. A
pull request that touches the spec or config triggers a preview build in the team's own CI: base and
head are generated, diffed, tested and packaged, and one PR comment reports the result. Merging the PR
builds the release from the same preview. It replaces Stainless's GitHub Action and hosted preview
packages with a CI action that runs the local pipeline ([P8](../01-principles/principles.md)).

**Must do**
- **Config branches.** A branch of the spec and config, such as `preview/<head-ref>`, is built in isolation
  onto the `codegen/<B>` → `integrated/<B>` → `<B>` layering of [F37](f37-custom-code-preservation.md),
  so it never touches `next`. The base of a PR is built as `preview/base/<head-ref>`
  ([preview builds](https://www.stainless.com/docs/sdks/test/preview-builds/),
  [branches](https://www.stainless.com/docs/sdks/test/branches/)).
- **Preview build on a spec PR.** For each enabled target:
  - build base and head, run diagnostics, formatter, linter and tests ([F35](f35-tests-and-mock-server.md));
  - compute the SDK diff and the public-surface diff, and run breaking-change detection
    ([F41](f41-breaking-change-detection.md));
  - package installable artefacts: an npm tarball, a Python wheel and sdist, a Go module commit, and the
    equivalent for every other target.
- **One PR comment**, updated in place on every push: per-target result; diagnostics introduced or fixed
  by the PR; the SDK diff (or a link to it when large); detected breaking changes; install instructions
  pointing at the CI artefacts; and the proposed commit message per SDK, editable in the comment
  ([preview-builds blog](https://www.stainless.com/blog/ship-api-changes-without-breaking-sdks-preview-builds-show-you-exactly-what-will-happen/)).
- **Merge.** When the PR merges, the action builds from the merged preview branch, commits to `generated`
  and integrates ([F37](f37-custom-code-preservation.md)), using the commit message from the comment.
- **The CI action.** A stainlex action with `build`, `preview` and `merge` modes, accepting the input names
  of Stainless's `upload-openapi-spec-action` so an existing workflow needs only its `uses:` line changed
  ([upload-openapi-spec-action](https://github.com/stainless-api/upload-openapi-spec-action)):
  - honoured: `oas_path`, `config_path`, `commit_message`, `fail_on` (`never`, `note`, `warning`, `error`,
    `fatal`; default `error`), `make_comment`, `multiple_commit_messages`, `github_token`, `branch`,
    `merge_branch`, `base_revision`, `base_branch`, `default_branch`, `output_dir`,
    `documented_spec_path` (the decorated spec of [F36](f36-code-samples.md)), `log_level`;
  - accepted and ignored with a Note, because there is no hosted service: `stainless_api_key`, `org`,
    `project`;
  - `guess_config` (an LLM-drafted config) uses the optional assist plugin only if the user enabled it
    ([D13](../06-decisions/decision-log.md)); otherwise it falls back to `stainlex init`'s deterministic bootstrap ([F9](f09-config-bootstrap.md));
  - outputs: `outcomes` (per target: result, commit, artefact location), `base_outcomes`,
    `documented_spec_path`.
- **Spec preparation.** The action can combine several specs into one and upgrade Swagger 2, as
  Stainless's `prepare/combine` and `prepare/swagger` did; both delegate to [F1](f01-openapi-ingestion.md).
- **GitLab.** A CI template with the same modes and inputs as upper-case variables, commenting on merge
  requests with a `GITLAB_TOKEN`. Stainless's GitLab path needed an API key because GitLab had no OIDC to
  its service; stainlex needs neither.
- **Spec polling.** Stainless could poll a spec URL hourly ([automate builds](https://www.stainless.com/docs/sdks/publish/automate-builds/)).
  Stainlex generates an optional scheduled workflow that fetches the URL and opens a spec PR when it
  changes, which then gets a normal preview build.
- **Safety.** Preview builds on PRs from forks run without write tokens or secrets; the comment is posted
  by a separate, privileged job that only reads the artefacts.
- **No telemetry.** Stainless's action reported telemetry unless `STAINLESS_DISABLE_TELEMETRY` was set.
  Stainlex's action reports nothing ([D7](../06-decisions/decision-log.md)).

**Hosted Stainless pieces and their replacement** ([P8](../01-principles/principles.md))

| Stainless piece | Stainlex replacement |
|---|---|
| Builds on Stainless servers, triggered by the action | The pipeline runs inside the CI job |
| Preview packages on `pkg.stainless.com` | CI artefacts, or a pre-release published by the user's own workflow |
| Staging repos receiving preview branches | Preview branches in the production repo, or artefacts only |
| Hourly spec-URL sync in the dashboard | A scheduled workflow in the user's repo |
| Studio and code links in the comment | Links to the user's self-hosted Studio when configured ([F43](f43-studio.md)) |

**Stainless behaviour honoured**
- Preview branches, the comment's contents, editable commit messages, merge-from-preview and the
  action's inputs and outputs, from the sources above. Stainless's Free tier capped CI preview builds at
  100 a month; unlimited here ([P10](../01-principles/principles.md)).
- References: [platform workflow](../03-stainless-reference/platform-workflow.md),
  [repo and release](../03-stainless-reference/repo-and-release.md),
  [pricing and tiers](../03-stainless-reference/pricing-and-tiers.md).

**Out of scope**
- Hosting artefacts beyond the user's CI.

**Evidence**
- https://www.stainless.com/docs/sdks/test/preview-builds/, retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/test/branches/, retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/publish/automate-builds/, retrieved 2026-10-28.
- https://github.com/stainless-api/upload-openapi-spec-action, retrieved 2026-10-28.
- https://www.stainless.com/blog/ship-api-changes-without-breaking-sdks-preview-builds-show-you-exactly-what-will-happen/, retrieved 2026-10-28.
- Notes: [raw 06 §16, §19](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 03 §2](../99-method/raw/03-platform-and-workflow.md).

**Acceptance**
1. A PR adding one endpoint gets one comment listing, per v1 target, success, one new method in the SDK
   diff, no breaking change, and an install command that works from the CI artefact.
2. Replacing `stainless-api/upload-openapi-spec-action/preview@v1` with the stainlex action, inputs
   unchanged, produces a working preview with a Note for each ignored input.
3. `fail_on: warning` fails the job when the PR introduces a Warning; `fail_on: never` never fails it.
4. A PR from a fork gets a preview comment without the build job holding any write token.
5. After merge, `generated` and `next` receive the commit message as edited in the comment.

**Note (2026-11-15, M6 task 587, coordinator ruling).** A target whose preview artefact cannot be packed (the npm tarball, the Python wheel and sdist, or the Go module commit) raises `Action/ArtefactPackFailed` at Error severity. A preview that cannot offer its install command is a failed preview, so under the default `fail_on: error` the job fails. A workflow that accepts previews without artefacts relaxes it through `fail_on`. This is stainlex's own choice. The acceptance criteria are unchanged.

**Note (2026-11-15, M6b task 594, fix round 1, coordinator ruling).** Under GitLab CI each action input is the upper-case variable `STAINLEX_<NAME>` (`oas_path` is `STAINLEX_OAS_PATH`), not the bare `<NAME>`. GitLab injects project, group and instance variables into every job, so a bare `BRANCH`, `ORG` or `LOG_LEVEL` could silently become an input. The prefix is stainlex's own choice, UNCONFIRMED against any GitLab convention. A bare name is never read. The F40 text's "upper-case variables" is read with this prefix.

**Note (2026-11-16, M6 task 591).** The action has a fifth mode, `release`, run in the SDK repository from `apps/action/templates/release-workflow.yml`: it keeps the release PR current and tags and releases on its merge ([F38](f38-versioning-and-release.md), note of 2026-11-16). It reads `config_path` and `github_token`; any other input that is set raises `Action/InputNotUsed`.

**Note (2026-11-15, M6 task 589).** "Safety" is two generated workflows (`apps/action/dist/workflows/`). The `pull_request` one has `contents: read`, names no secret, runs `preview` and uploads `preview-comment.json` as its own artefact even when the preview failed; on a fork's pull request `preview` raises `Action/ForkPreviewReadOnly`. The `workflow_run` one has `actions: read` and `pull-requests: write`, has no checkout and no `run:` step, downloads that artefact and runs a new `comment` sub-action. `comment` refuses, before any request, a document above 1 MiB (16 times the forge's 65,536-character comment limit), one that is not JSON, one outside the closed schema, or one whose `headRef` is not the run's head branch. It takes the pull request from the trusted `workflow_run` event, never from the document: the one open pull request from `<head owner>:<head branch>` whose head is still the run's commit, so a late, older run is refused rather than overwriting a newer comment. The sub-action name and the cap are stainlex's own choices. GitHub's permission, fork-token and `workflow_run` semantics are UNCONFIRMED (no pinned read); the event fields are typed from the pinned REST description at `e4d3628f`. The acceptance criteria are unchanged.

**Note (2026-11-16, M6 task 589 fix rounds 1 to 3, coordinator rulings).** This Note supersedes the 2026-11-15 Note on five points.
- A late run whose pull request has moved on (a newer push, or a close) is no longer refused. `comment` posts nothing, raises the `Action/PreviewCommentNotPosted` Note and exits 0. Two open pull requests from the same branch at the run's commit are still refused.
- `make_comment` is honoured by `preview` and defaults to `true` (a stainlex choice, UNCONFIRMED: the upstream action documents no default). With `false`, `preview` writes no comment document and the workflow uploads none. The comment workflow first asks whether the run uploaded the comment artefact (`actions/list-workflow-run-artifacts`, filtered by name, pinned at `e4d3628f`); with none it skips the download and the comment and stays green, while a download that fails stays red.
- A third generated workflow, `stainlex-push.yml`, owns every push to the base branch (`branch`'s default, `main`) and runs a new `push` sub-action.
  - For each commit the push carried (`commits[]`, pinned `webhook-push`), `push` looks up the merged pull requests whose `merge_commit_sha` is that commit (`repos/list-pull-requests-associated-with-commit`, pinned at `e4d3628f`), merged into the pushed branch and holding the action's own preview comment.
  - Exactly one, whose merge is the pushed tip, runs `merge`. None, including a direct push and a push that carries no commit (a reset back to an old merge), runs `build`.
  - Several, or one below the tip, cannot be integrated one by one, because `merge` rebuilds at the checked-out tip. `push` raises the `Action/PushMergesRefused` Note naming them in commit order (UNCONFIRMED) and fails, running neither mode.
  - The checkout has `fetch-depth: 2`, so the first parent that `merge` and `build` diff against for a computed commit message is present. The `concurrency` group is one per SDK repository and branch, with `cancel-in-progress: false` and `queue: max`, so that pushes are meant to wait their turn; without `queue: max` a newer push cancels a pending one (an unpinned GitHub changelog, 2026-05-07; UNCONFIRMED, as are the queue's ceiling and order).
  - How soon GitHub associates a merge commit with its pull request after the push is UNCONFIRMED; a run that looks before then builds.
  - Each event has exactly one owning workflow: preview runs on `opened`, `synchronize` and `reopened`, comment on `workflow_run`, and push on `push`. No workflow runs on a closed pull request, so a fork's merged pull request never depends on a read-only token.
- A marked comment counts only when the action's own identity wrote it (`github-actions[bot]`, the generated workflows' `GITHUB_TOKEN`; UNCONFIRMED). `comment` never updates a person's comment that carries the marker, and `push` never takes one for a preview.
- `output_dir` in the `comment` sub-action's metadata is described as the directory the document was downloaded into.

GitHub's activity types, `push.branches`, `concurrency`, step outputs and `actions/github-script` semantics are UNCONFIRMED. The acceptance criteria are unchanged.

**Note (2026-11-21, M6 task 589 fix round 4, coordinator rulings).** This Note supersedes the 2026-11-16 Note on the push decision and the comment author.
- `push` counts every merged pull request into the pushed branch whose merge the push carried, previewed or not. It runs `merge` only when the tip's own previewed pull request is the only one. No previewed one runs `build`. Any other mix raises `Action/PushMergesRefused`, naming every pull request in commit order and marking those not previewed, and runs neither mode.
- `push` always looks up `after` along with `commits[]`, so the tip is found even when the list leaves it out. A push that lists no commit still looks nothing up and builds, so a reset back to an old merge never runs it again. A push that lists 2048 or more commits (the pinned `webhook-push` cap) may be truncated, so it raises `Action/PushMergesRefused` naming the truncation, before any request.
- Known limitation: a direct commit, from no pull request, pushed below a previewed tip merge cannot be found by pull-request lookup, so it is folded into that merge.
- A new optional input, `preview_comment_author`, names the login whose marked comment counts; unset, it is `github-actions[bot]`. Like `spec_url` it is stainlex-only: the upload action has no such input. Only `comment` and `push` read it; every other mode raises `Action/InputNotUsed` when it is set. It is never inferred from the token. The generated comment and push workflows both pass it from one value, and the two must agree: a mismatch makes `push` build instead of merging. UNCONFIRMED (no pinned read): that `GITHUB_TOKEN` comments as `github-actions[bot]`, that no user can register a `[bot]` login, and that an installation token cannot read its own login from `GET /user`.
- For task 590: the commit messages `merge` reads from the preview comment are, for a fork's pull request, text the fork supplied, and the comment job's validation is the only gate on them.

**Note (2026-11-22, M6 task 590 fix round 2).** This Note amends the 2026-11-21 Note on who reads `preview_comment_author`.
- `push` hands the tip's previewed pull request to `merge` as it found it; `merge` does not look it up again. The standalone `merge` sub-action still reads the pull request from a `pull_request` event with the `closed` action, though no generated workflow runs it.
- `merge` also reads `preview_comment_author`, because `push` hands it on with `github_token`: `merge` reads the edited messages only from a marked comment that login wrote, and computes them otherwise.
- The login is compared case-insensitively, because GitHub logins are case-insensitive (UNCONFIRMED, no pinned read).
- The edited messages are data only: each reaches git as one argument of a process spawned without a shell. For a fork's pull request they still drive F38 versioning, by design.

**Note (2026-11-22, M6 task 596).** The action on a runner and its published form.
- A runner checks the action out with no `node_modules`, so the TypeScript lint and test steps' packages (`typescript`, `jest`, `ts-jest`, the `@types` packages, `ws`, `standardwebhooks`) and Prism are found through `STAINLEX_TOOLCHAIN_NODE_MODULES`, a `node_modules` directory searched before stainlex's own installation (`IToolchain.resolveModulesDirectory`). The variable's name is stainlex's own, to be confirmed.
- The generated preview and push workflows, and both GitLab jobs, install those packages with npm at the lockfile's exact versions into the runner's temporary directory and name it, before the action runs. That a runner image has npm and reaches the npm registry is UNCONFIRMED.
- A workflow that only swaps `uses:` gets no install step, so its lint step fails with the package named. It also posts no comment, because posting is the separate comment workflow's job (`github_token` raises `Action/InputNotUsed` in `preview`).
- The published action is `apps/action/dist` committed as the root of a release ref, so `uses: <owner>/<repository>/<mode>@<ref>` finds `<mode>/action.yml`. `test/e2e/m6-f40-action.e2e.spec.ts` runs acceptance 1 to 5 from a depth-1 clone of such a ref. How stainlex itself cuts that ref is not yet decided.

**Note (2026-11-22, M6 task 596 fix round 1, coordinator rulings).** This Note supersedes the earlier 596 Note on the `uses:`-only workflow and on how the action is released.
- The action installs its own check toolchain. When `STAINLEX_TOOLCHAIN_NODE_MODULES` is unset, `build`, `push`, `preview` and `merge` install the packages that the bundle lists at the lockfile's exact versions (`dist/check-toolchain.json`), with the npm bundled with the running Node, into `<RUNNER_TEMP>/stainlex-toolchain`, then name that directory. A directory that already holds every package at its version is reused without npm. A failed install is the typed `CheckToolchainInstallFailedException` (exit 1). The generated workflows' install step stays as the fast path. That a runner reaches the npm registry, and `RUNNER_TEMP`, are UNCONFIRMED.
- A workflow that only swaps `uses:` therefore gets a working preview. Acceptance 2 asks for a working preview and a Note per ignored input, not a comment from the preview job. So `preview` still posts nothing, and `github_token`, which it does not use, still raises `Action/InputNotUsed`. The comment comes from the comment workflow, for a fork and for a same-repository pull request alike.
- The AST merge runs from the published action. `web-tree-sitter.wasm` is shipped beside `dist/main.mjs`, and the grammar files under `dist/tree/merge-grammars/`, which `@stainlex/repo` finds from its own place in the bundle.
- The action is released by `.github/workflows/release-action.yml`, run by hand with a tag. It builds `dist/` and pushes it as the root tree of a commit on the `action-dist` branch, whose parent is the previous release, and tags that commit. Nothing of `dist/` is committed on a source branch. Running it is the maintainer's step. Its `contents: write` push, `workflow_dispatch` inputs and bot identity are UNCONFIRMED.

**Note (2026-11-22, M6 task 596 fix round 2, coordinator rulings).** This Note supersedes the fix round 1 Note on how the action installs its toolchain and how it is released.
- The bundle ships the toolchain as an npm project, `dist/check-toolchain/`: a `package.json` and a `package-lock.json` derived offline from `pnpm-lock.yaml`. It covers every package, the transitive ones too, at the version and integrity stainlex is tested with. The action installs it with `npm ci --ignore-scripts`, so no install script runs. The closure's only install script is `@scarf/scarf`'s `postinstall`, a usage report, and no package needs one.
- The install is atomic. npm writes into a sibling `<dir>.partial-<pid>`, which is removed on any failure and renamed into place only after npm exits 0. A directory is reused only when it holds `node_modules` and a `package-lock.json` byte-equal to the bundle's.
- The generated workflows' install step, the fast path, also passes `--ignore-scripts`, but pins only the top-level packages; the action's own install pins all of them. That `npm ci` accepts lockfile entries with no `resolved` field is UNCONFIRMED.
- `release-action.yml` runs only from `main`, with a `v`-prefixed tag that `git check-ref-format` accepts.
  - A `contents: read` build job, with no stored credentials, uploads `dist/` as an artefact.
  - A `contents: write` job that installs and builds nothing then commits that artefact and pushes the branch and the tag with `git push --atomic`.
  - A fetch failure fails the run; only an absent branch or tag is tolerated, checked with `git ls-remote --exit-code`.

**Note (2026-11-28, M6 task 598): status after M6b.** The front matter moves from `specified` to `in-progress`; what stays open is in `open_in_later_phase`. The notes above are left as written.
- **Acceptance 1 to 5 pass on TypeScript.** `test/e2e/m6-f40-action.e2e.spec.ts` (task 596, merged `688cb72d`) runs `f40-acceptance-1` to `-5` from a depth-1 clone of a released `apps/action/dist` against the scripted GitHub API, 7 of 7 tests. "Per v1 target" in acceptance 1 is checked for TypeScript only. The Python wheel and sdist packing has its own e2e (`m6-action-preview-python-pack`, task 587).
- **The action's modes, as built.** Seven, not the five the plan names: `build`, `push`, `preview`, `comment`, `merge`, `sync` and `release` (`ActionMode`). `push` and `comment` are the two the fork-safety design added (589). The published `dist/` holds one sub-action directory per mode, `action.yml`, the generated workflows (`dist/workflows/`), the GitLab template (`dist/gitlab/`), the wasm grammars and `check-toolchain/`. Merged by task: 585 (`a30a6b98`), 587 (`483050fd`), 589 (`8cda6035`), 590 (`d9e6207e`), 591 (`ba9755e0`), 592 (`a524b899`), 594 (`c8514d3a` to `a1f7fe64`), 595 (`d7425959`), 596 (`688cb72d`).
- **`Action/InputNotUsed`.** One Note per input that is set but unused by the mode that ran. Task 592 reused the code task 586 added and dropped its own `Action/InputNotUsedByMode`. [F4](f04-diagnostics.md) has the row; the M6 task list's table of new codes now points there.
- **Conflict reviews on a forge.** `build` mode opens the conflict review on GitHub, or on GitLab under GitLab CI (586-F, `f7e586a7`). `merge` mode reads edited commit messages only from the preview comment the action's own login wrote.
- **Open.** The `stainlex init` fallback (task 585, owner M7); config branches (569-W); Python and Go end to end (task 520). Task 596 left three items for the next action-template task: two toolchain install paths (the action's own `npm ci` and the generated workflows' fast path), the wording of a comment at `release-action.yml:21`, and a temporary-directory race shared by the install paths.

**Note (2026-12-06, M7 task 644 review): the `build` mode commits an endpoint addition as `chore`.** Recorded only, not fixed here. On hypeman-ts and lumaai, success criterion 7's spec change (one new endpoint) through the action's `build` mode lands on `generated` and `next` as `chore: update generated SDK`, the fixed text of `i-build-request.ts`. The release PR then plans a patch (0.2.3, 1.18.3), not the `feat` minor the change calls for. This goes against [F38](f38-versioning-and-release.md)'s rule that commit messages are derived from the SDK-model diff (F38 lines 57 and 69, task 574's `CommitMessageService`) and its bump rules (lines 116 and 117). The cause is that only the `merge` mode wires a `commitMessageSource`: `build --integrate`, which the `push` flow runs when no pull request was previewed, does not. **Open (owner: M7 follow-up: F40 build-mode CommitMessageService wiring).**

**Note (2026-12-06, M7 follow-up: F40 build-mode CommitMessageService wiring).** Task 644's review (finding 3) recorded that `build` committed every generated change as the fixed `chore: update generated SDK`, so a push with no previewed pull request (the `push` flow's `build` path) released a patch for an added endpoint ([F38](f38-versioning-and-release.md), note of 2026-12-06). `build` now computes each generated commit's message from the SDK-model diff between the checkout's first parent and the checkout, with the same `CommitMessageFromDiffService` `merge` uses for a target with no edited block.
- `build` reads `multiple_commit_messages`, as `merge` does; it no longer raises `Action/InputNotUsed` for it.
- The checkout must hold the first parent. The generated push workflow's `fetch-depth: 2` and the GitLab template's `GIT_DEPTH: "0"` already do; a hand-written `build` workflow on a depth-1 checkout fails with `buildBaseMissing` (exit 2) naming `fetch-depth: 2`. A full checkout of the repository's first commit commits with the fixed text and the `Action/CommitMessageNotComputed` Note.
- **Fix round 1 (coordinator rulings): a diff that does not build.** When the parent side does not build, as on a push that fixes a broken config, `build` keeps the fixed text and raises `Action/CommitMessageNotComputed` as a Warning, located at the parent build's first failure (a position in `HEAD^1`) and for its target, whose fix says the message could not be derived, that the release type may be understated, and that `codeflow.detect_breaking_changes` ([F41](f41-breaking-change-detection.md)) is the guard. When the checkout side does not build, the build fails anyway, and the Note stays. The Warning sits in the mode's diagnostics, so under `fail_on: warning` the generated commit has already landed when the job exits 1.
- **Build and merge differ on purpose (owner: coordinator ruling, M7 follow-up fix round 1).** `merge` still fails on a diff that does not build. `build` is unattended: failing it would block every push until the spec changes, and an understated release is caught by F41's break detection and the release PR's title (F38 acceptance 2). `merge` runs after a person reviewed the preview and its proposed message, so a message it cannot compute is better surfaced to that person as a failure. Stainlex choices, UNCONFIRMED.
- Acceptance 5 is unchanged: the messages people edit in the preview comment reach `generated` and `next` through `merge`. `build` has no comment to read.

**Note (2026-12-06, M7 closing task C-branch-merge, F40 open items 2 and 3 closed): config branches in the action.** This supersedes "config branches (569-W)" in the "Open" bullet of the as-built note, which is left as written. Details in the [F37](f37-custom-code-preservation.md) note of the same date.
- `build` reads `branch` (upstream `build/action.yml`, default `main`; pinned read of 2026-12-08 in [platform workflow](../03-stainless-reference/platform-workflow.md)). A value other than `main` builds that config branch onto `codegen/<B>` → `integrated/<B>` → `<B>` with `build --integrate --config-branch`, and pushes nothing. Stainlex's reading, UNCONFIRMED.
- `merge` reads `merge_branch` (upstream `merge/action.yml`, the merged Stainless branch, matching the preview's `branch`; same pinned read). Once the merged build is integrated, the config branch's own custom code is copied onto each integrated branch with `ConfigBranchService.mergeIntoParent`, vetted with the target's type check before the branch moves, and pushed with it. A copy that conflicts or fails the check stops with `configBranchConflict` and opens no review (ON-61). Unset, nothing is merged and `Action/ConfigBranchNotMerged` (Note) says so (P1); the upstream default `preview/<head ref>` is not taken, because stainlex's preview builds no config branch (UNCONFIRMED). Under `--push` the integrated branch is pushed twice, after the integration and after the copy, both fast-forward only. Under GitLab CI the template still declares no `merge_branch`, since `merge` is GitHub-only.
- Tested: `build-mode.service.spec.ts` (`branch` other than `main` → `configBranch`, no push, no `Action/InputNotUsed`; `main` → unchanged), `merge-mode.service.spec.ts` (`merge_branch` → `mergedConfigBranch`; unset → none), and the F37 specs named in its note.
- Still open: a config-branch build in CI pushes nothing, so `merge` on another runner needs `<B>` and `integrated/<B>` pushed by hand (open item, owner phase 3, user decision 2026-12-08); acceptance 1 to 5 on Python and Go.

---

**Depends on:** [F4](f04-diagnostics.md), [F37](f37-custom-code-preservation.md),
[F38](f38-versioning-and-release.md), [F41](f41-breaking-change-detection.md),
[F42](f42-stainlex-cli.md)
**Applies:** [P6, P8, P10](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**Note (2026-12-06, M7 close, `p2-c-init-fallback`): the `guess_config` fallback to `init` is wired in `build` mode.** The first entry of `open_in_later_phase` is removed: it waited for `init` to leave its later-phase stubs, and [F9](f09-config-bootstrap.md) is `built`. With `guess_config` set, `build` mode now runs `stainlex init` in the checkout when no config exists (neither `config_path` nor discovery finds one), then builds the drafted `stainlex.yml`. It raises `Action/GuessConfigWithoutAssist` naming the drafted file and saying `init` drafts the TypeScript target only (`initTargets`), and the file exists in that run's checkout only, so the Note asks for it to be committed. Where a config exists, `init` does not run, because it never replaces a config (F9 acceptance 4) and would write `stainlex.init.yml` beside it; the Note says the existing config is used. A run whose `init` wrote nothing (an invalid spec) returns `init`'s diagnostics and builds nothing. The other modes keep the existing-config Note. This matches the [F04](f04-diagnostics.md) row. Stainlex's choices, UNCONFIRMED against Stainless: running the fallback in `build` mode only, and treating `config_path` as an existing config. Upstream's `guess_config` is described as updating an existing config and as excluded with `config_path`; see [platform workflow](../03-stainless-reference/platform-workflow.md). The test is in `apps/action/src/services/build-mode.service.spec.ts` (`BuildModeService guess_config`).

**Note (2026-12-08, M7 close, [D117 and D123](../06-decisions/decision-log-phase-2-close.md)).** By the user's decision of 2026-12-06 (triage B-4), success criterion 7, the lumaai release and the Python preview pack are accepted as the Python and Go evidence, and the per-acceptance Python and Go matrix is owned by phase 3. By the user's decision of 2026-12-08, a config-branch build keeps pushing nothing, and the merge on a fresh runner is owned by phase 3. The page stays `in-progress`.

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 2 open entries in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.

**Note, 2026-12-25 (D129, D168).** The Python and Go per-acceptance matrix (D117) and the config-branch push gap (D123) are owned by `phase 4`.

**Note, 2026-12-25 (D129, D168).** The open entry "Studio links in the preview comment" says the Studio is phase 3 in its reason text. The Studio (F43) is phase 4 under D168, and the entry's owner now says so; the reason text is history and is not rewritten.

**Note, 2027-01-01 (acceptance 1 to 5 on Python and Go, D117, and the generated workflows as a user gets them).** One description, `describeF40Acceptance` (`test/e2e/m6-f40-acceptance.ts`), runs on all three languages through the released action: `m6-f40-action.e2e.spec.ts` for TypeScript, `m6-f40-python-go.e2e.spec.ts` for Python and Go, `f40-acceptance-1` to `-5` each. Acceptance 1 and 5 run the files `stainlex-preview.yml`, `stainlex-preview-comment.yml` and `stainlex-push.yml` step by step (`m6-f40-workflow-runner.ts`) on fresh checkouts, with only the example values replaced that their headers ask for. Stood in for are the steps that install tools from the network and the probe script; that GitHub runs the files this way stays UNCONFIRMED. The Python and Go writers do not take streaming events without a declared model or (Go) file uploads yet, so their API repository leaves the fixture's `messages` and `files` resources out. The merge's negative control, a toolchain without its test tool, runs on TypeScript, whose tools the action installs itself.

Faults found and fixed, each shown by a failing test first. The wording and the names are stainlex's own, UNCONFIRMED.
- **No preview worked from `actions/checkout`, in any language.** `GITHUB_BASE_REF` is a branch name, and a pull request's checkout holds that branch as `origin/<name>` only, so `preview` stopped with `No commit 'main'`. It now reads `origin/<name>` when there is no local branch of that name. `base_revision` is taken as written.
- **A Go preview failed without a clone of the SDK repository,** which `stainlex-preview.yml` never made, and the command it printed could not work: `go get <module>@<commit>` named a commit that exists in the run's own clone only. The CI artefact now holds the module's directory, `artefacts/go`, and the comment says `go mod edit -replace <module>=<directory>`, then `go get <module>`. No clone is needed, so no secret either, and a fork's preview works too. Where the output path is a clone, the commit on `codegen/preview/<ref>` is still made and named. The test installs each artefact as the comment says: npm, pip and go.
- **`stainlex-push.yml` checked no SDK repository out,** so every push failed in every language. It now has that step, for one SDK, with the secret `STAINLEX_SDK_TOKEN`; its header says what to fill in, to repeat the step for each SDK, and which right the token needs.
- **Neither workflow set up uv, Python or Go.** Both do now, with the release workflows' pinned steps. The header says to delete those of a language you do not build.

**Open: the GitLab template.** It clones the action and the SDK repository now, but its `node:24` image has neither uv nor Go, so its header asks the user of a Python or Go SDK for another image. No test runs its jobs.

**Note, 2027-01-01 (where the action is published; rulings of the controller).** This supersedes the 2026-11-22 Notes on `release-action.yml` and on "where you publish the action". Until now the action was never published, and every workflow said `uses: <owner>/<repository>/<mode>@<ref>`, so nobody could use it as written.
- **Place and names.** The action stays in `stainlexhq/stainlex`: `dist/` is the root of the branch `action-dist`, and each release has the tag `action-v<version>`, with the version of the CLI. That tag never moves. `action-v<major>`, now `action-v0`, moves with each release. No name starts with `v`, whose tags start `release.yml`.
- **Publishing** is the job `action` of `release.yml`. It needs `npm`, so it waits for the same approval by the owner. It alone has the right to write, and it installs and builds nothing: it takes the `dist/` of the job `build`. `tools/release/publish-action.sh` makes the commit and pushes the branch and both tags at once. `release-action.yml` is gone. Its upload would have left out every folder whose name starts with a dot, 50 of them in `dist/`; the new one keeps them. A dry run asks the repository whether it would take the push.
- **Generated files** name `stainlexhq/stainlex/<mode>@action-v<version of the release they came with>` (`apps/action/tools/published-action.mjs`). `stainlex-spec-sync.yml` is shipped with the others now; before, it was in the source only. Their comments are for the user alone.
- **Tested.** `tools/publish-action.spec.ts` (two releases, a second run, other files under a published version, a dry run, a refused ref), `tools/release-workflow.spec.ts` (the job), `generated-workflows.spec.ts` (no placeholder for the action, each value explained, no internal remark). The e2e publishes `dist/` with the same script to a local repository, clones the tag and runs the files of preview, comment, push, sync and release.
- **A workflow file copied before.** Copy it again. By hand: name the action as above; in both files add the uv, Python and Go steps for the languages you build; in the push workflow add the checkout of each SDK repository.
- **What only a run on GitHub can prove:** that the job's token may push the branch and the tags, that GitHub finds `<mode>/action.yml` under the tag, and the triggers, rights and artefacts of the generated files.

**Note, 2027-01-01 (a config branch across two runners, D123).** This closes "a config-branch build in CI pushes nothing, so `merge` on another runner needs `<B>` and `integrated/<B>` pushed by hand" of the 2026-12-06 note. By the controller's ruling the default stays as D123 has it. Stainlex's own, UNCONFIRMED against Stainless.
- **The input `push_config_branch`** (stainlex only, `true` or `false`, off when unset) is read by `build` with a `branch` other than `main`. When it is `true`, each target's `codegen/<B>`, `integrated/<B>` and `<B>` are pushed to its SDK repository once the build is integrated and the custom code held. With `branch: main` it has no effect and raises `Action/InputNotUsed`. The CLI has no such flag and still refuses `--push` with `--config-branch`.
- **What it pushes, and how.** One atomic push per SDK repository, fast-forward only, never forced. `merge` reads `<B>` and `integrated/<B>`. `codegen/<B>` goes along because the next build on a fresh runner would otherwise start that branch again and conflict with its own earlier commits. `<B>` belongs to people, so it is pushed only where the build itself created or moved it. Nothing else is pushed: `generated`, `next` and the release branch stay as they are.
- **What it refuses, before anything is built** (`configBranchRefused`): a `<B>` that is the release branch, one that is the default branch of `origin`, and one that `origin` has without an `integrated/<B>`, which no build pushed. Git cannot tell whether a branch is protected. The forge rejects a push to a protected branch, and since the push is atomic, none of the three lands (`pushRejected`).
- **Rights.** The push uses the git credentials of each SDK checkout, which need to write that repository's contents and nothing else. Do not give them the right to bypass branch protection.
- **`merge` on a fresh runner** takes `<B>` and `integrated/<B>` from `origin` where the clone has no local branch. Before, it looked at local branches only and refused even branches pushed by hand. It does so before anything is built, because the integration itself looks at the two when it meets a conflict that was solved on the config branch (F37); `build-integrate.merge-config-branch.acceptance.spec.ts` holds that order.
- **Fault found and fixed.** A config-branch build in a fresh clone stopped with `No commit 'refs/heads/generated'`, because it expected a local `generated`. It now takes `origin`'s.
- **Limits.** A build that stops with a conflict pushes nothing. The pushed branches stay after the merge: delete them by hand.
- **Tested.** `config-branch-runners.acceptance.spec.ts` runs `build` and `merge` on two clones, each deleted after its run, with a local bare SDK repository between them, with the input and without it. `config-branch-publication.service.spec.ts` covers a second build from another clone, a push that loses a race, a protected branch and each refusal. `build-mode.service.spec.ts` and `action-input.service.spec.ts` cover the input.
