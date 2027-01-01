---
id: F38
title: Versioning, changelog and release PRs
status: in-progress
area: workflow
phase: 2
depends_on: [F4, F37, F41, F42]
stainless_keys: [codeflow, codeflow.reviewers, "targets.*.publish.release.branch", "targets.*.publish.release.prerelease"]
---

# F38 — Versioning, changelog and release PRs

**Area: workflow · Phase 2 · Stainless parity: full · Advanced release management free in stainlex (P10)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature turns the commit history of each SDK repo into **versions and releases**. Commits
follow Conventional Commits; a release pull request stays open from the integrated branch to the release
branch with the next version and changelog; merging it tags a release, which triggers publishing
([F39](f39-publishing.md)). SDK owners review and merge; nothing is released without that merge.

**Must do**
- **Release PR.** While `next` has unreleased commits, keep one PR open from `next` to the release branch,
  titled `release: X.Y.Z` with the computed version and the changelog in its body
  ([publish docs](https://www.stainless.com/docs/sdks/publish/)). The release branch is
  `targets.<lang>.publish.release.branch`, else the `#branch` of `production_repo`, else `main`.
  `codeflow.reviewers` are requested on it.
- **Version rules** (Conventional Commits): `feat` bumps minor; `fix` and `docs` bump patch; a breaking
  change (`!` or a `BREAKING CHANGE` footer) bumps major, but only from `1.0.0`; before that it bumps minor.
  A breaking change found by [F41](f41-breaking-change-detection.md) is marked breaking even if the
  commit message is not.
- **Overrides.** Editing the release PR's title to another version, including a pre-release such as
  `2.0.0-beta.1`, releases that version.
- **First version and maturity.** A new SDK starts at `0.1.0-alpha.1`. Stainless recommended staying
  alpha while diagnostics show Errors, `0.0.x` while Warnings remain, `0.x` while unacknowledged Notes
  remain, and `1.0.0` once clean; `stainlex release status` reports where an SDK stands on that ladder.
- **Pre-releases.** `targets.<lang>.publish.release.prerelease: true` marks the GitHub release as a
  pre-release.
- **Changelog.** `CHANGELOG.md`, grouped by type: Features, Bug Fixes, Performance Improvements, Reverts,
  Chores, Documentation, Styles, Refactors, Build System; `test` and `ci` hidden, as in Stainless's
  release-please configuration ([lithic-node](https://github.com/lithic-com/lithic-node)).
- **release-please compatibility.** Stainless ran release-please. Stainlex reads and writes the same
  `release-please-config.json` and `.release-please-manifest.json`, and uses the same `release-please--*`
  branch naming, so an adopted repo's release state carries over without a reset
  ([repo adoption](../04-migration/repo-adoption.md)). Whether stainlex embeds release-please or
  reimplements its rules is an implementation choice ([architecture v2](../07-implementation/architecture-v2.md)).
- **Tags.** `vX.Y.Z` (with the `v`, which Go requires) on the release commit, then a forge release whose
  notes are the changelog section.
- **CI identity.** The release must be created with a token that triggers the publish workflows. A
  release created with GitHub's default `GITHUB_TOKEN` does not trigger other workflows, so the user
  supplies a GitHub App token or a personal token (observed in a customer's post-wind-down pipeline,
  [raw 06 §20](../99-method/raw/06-spec-targets-workflow-research.md)).
- **Commit messages for generated changes.** Stainless's default was `feat(api): api update`. Stainlex
  writes a deterministic message derived from the SDK model diff (for example listing added and removed
  methods), and the user can edit it in the preview PR ([F40](f40-preview-builds-and-ci.md)).

**Stainless behaviour honoured**
- Release PR, version rules, overrides, first version and maturity ladder: [publish docs](https://www.stainless.com/docs/sdks/publish/).
- `codeflow`, `codeflow.reviewers`, `publish.release.branch`, `publish.release.prerelease`:
  [config reference](https://www.stainless.com/docs/reference/config/). Other `codeflow` keys are owned by
  [F34](f34-readme-and-repo-scaffolding.md) (`code_owners`), [F39](f39-publishing.md)
  (`release_environment`, `publish_packages`) and [F41](f41-breaking-change-detection.md)
  (`detect_breaking_changes`).
- **AI commit messages** were an organisation setting with no config key
  ([AI commit messages](https://www.stainless.com/docs/sdks/test/ai-commit-messages/)). Stainlex computes
  messages deterministically from the SDK model diff; LLM wording is only available through the optional assist
  plugin ([D13](../06-decisions/decision-log.md)).
- **Advanced release management** (prepared messages, annotated release PRs, publish after approval) was
  Enterprise-only and had no config keys ([advanced release management](https://www.stainless.com/docs/enterprise/advanced-release-management/)).
  Its useful part, annotating the release PR with detected breaking changes, is included here free
  ([P10](../01-principles/principles.md)).
- **Generator pinning** had no config key either; it is handled by editions and the generator version
  recorded in `.stats.yml` ([F3](f03-editions.md)).
- References: [repo and release](../03-stainless-reference/repo-and-release.md),
  [key mapping — config](../04-migration/key-mapping-config.md).

**Out of scope**
- Publishing to registries ([F39](f39-publishing.md)).

**Evidence**
- https://www.stainless.com/docs/sdks/publish/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/test/ai-commit-messages/, retrieved 2026-10-28.
- https://www.stainless.com/docs/enterprise/advanced-release-management/, retrieved 2026-10-28.
- https://github.com/lithic-com/lithic-node (`release-please-config.json`, tag v0.143.0), retrieved 2026-10-28.
- Notes: [raw 06 §15](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 03 §4](../99-method/raw/03-platform-and-workflow.md).

**Acceptance**
1. On an SDK at `0.4.2`, merging a `feat` and a `fix` into `next` opens a PR titled `release: 0.5.0`; at
   `1.4.2` a commit with `!` produces `release: 2.0.0`, while at `0.4.2` it produces `release: 0.5.0`.
2. Renaming the PR to `release: 0.5.0-beta.1` and merging tags `v0.5.0-beta.1`.
3. An adopted repo whose manifest says `3.2.1` continues at `3.2.2` or `3.3.0`, never at `0.1.0-alpha.1`.
4. The changelog lists features and fixes and omits `test` and `ci` commits.
5. A breaking change reported by F41 on a `fix` commit makes the next version a major bump from `1.0.0`.

---

**Depends on:** [F4](f04-diagnostics.md), [F37](f37-custom-code-preservation.md),
[F41](f41-breaking-change-detection.md), [F42](f42-stainlex-cli.md)
**Applies:** [P2, P3, P8, P10](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

---

## Update, 2026-11-11: observed release state

The release-please config fields, the release PR branch and title, tags, changelog shape and release creator are recorded with file, line and commit in [release and publish workflows observed](../03-stainless-reference/release-workflow-observed-v1.md) (task 551), retrieved 2026-11-11. The text above is left as written. Two points differ from it: the observed release PR head branch is `release-please--branches--main--changes--next`, and at the pinned commits review assignment is by `.github/CODEOWNERS` (read at the pinned commit but not hash-checked), not a `reviewers` field in the config. The mapping from `codeflow.reviewers` to either is UNCONFIRMED.

## Update, 2026-11-13: the version rules follow the pinned release-please source (ON-43)

[Task 571](../07-implementation/phase-2/m6-repo-plan-tasks-2-v1.md) read the rules from release-please itself, pinned at `googleapis/release-please` commit `ea20bc261acd75149f0be90890bb9c90e681eea7` (`test/reference/release-please-ea20bc26`, fetched by `pnpm reference:fetch`; a read-only evidence fetch, not a dependency, ON-36). The text above is left as written. Where it differs, this note governs. Citations are `src/<file>:<line>@ea20bc26`.

- **Which commits bump what.** The "Version rules" bullet lists `feat` as minor and `fix` and `docs` as patch. In the source, a breaking commit bumps major (minor before `1.0.0` under `bump-minor-pre-major`), a `feat` or `feature` bumps minor (patch before `1.0.0` under `bump-patch-for-minor-pre-major`), and **every other commit type bumps patch** (`versioning-strategies/default.ts:70-105`, `versioning-strategies/prerelease.ts:192-238`).
- **When a release exists.** It does not depend on the type. The release is skipped only when the changelog would be empty (`strategies/base.ts:331`, `:525`), so any commit of a type the changelog shows releases a patch: with the observed `changelog-sections`, that is every type but `test` and `ci` (`chore:` alone releases). The changelog's types come from the `changelog-sections` config (`changelog-notes/default.ts:65-69`); the preset used when the config has none is not pinned, so its defaults are UNCONFIRMED.
- **The pre-release counter.** Under `versioning: prerelease`, a pre-release version's counter advances for a patch bump, for a minor bump only when patch is `0`, and for a major bump only when minor and patch are `0`; otherwise the numbers bump and the pre-release part stays (`versioning-strategies/prerelease.ts:81-171`). So `1.2.0-beta.1` plus a breaking commit is `2.0.0-beta.1`, not `1.2.0-beta.2`. The counter is the last run of digits, zero-padded as written, and `.1` is appended when there is none (`:38`, `:58-76`). A stable version bumps to a stable one unless `prerelease-type` is set (`:99-105`).
- **Config fields.** `prerelease` (when `false` the pre-release part is dropped, `:239-246`) and `prerelease-type` exist in the source. The observed configs set `prerelease: true` and no type, so the first version `0.1.0-alpha.1` is stainlex's rule from the observed tags, not a configured value.
- **Commits a merge brings in.** The history since the last tag is the first-parent chain plus, for each merge, the commits reachable from its second parent and not from its first, each counted once ([overnight decisions, ON-43](../06-decisions/overnight-decisions-2026-11-11.md)). Cost if wrong: a version that differs from a Stainless release, which the release PR title can override.
- **Not settled by the pinned files, so UNCONFIRMED.** The `stainless-api/release-please` fork the observed configs name was not fetched, so any change it makes to these rules is unknown. `Release-As` footers are honoured upstream (`versioning-strategies/default.ts:74-83`) and not yet read by stainlex. Whether a breaking commit of a hidden type reaches the changelog through its note is not settled. Three stainlex choices are also UNCONFIRMED: the commit type is lower-cased (release-please's commit parser is not pinned); the version parser is stricter than upstream's unanchored `version.ts:17-18` (no leading zeros, no trailing text); and "a release exists when a commit of a changelog-visible type is present" is an inference from `strategies/base.ts:331` and `:525`, because the preset that renders the changelog is not pinned.

## Update, 2026-11-13: the release-please files (M6b task 572)

Stainlex reads and writes `release-please-config.json`, `.release-please-manifest.json` and the `extra-files` it lists itself ([architecture](../07-implementation/architecture-v2.md)). The text above is left as written. Where it differs, this note governs.

- **Newline.** The observed page says the manifest has no trailing newline in most repos. Rebuilt against the pinned SHA-256 values, `knock-go`, `anthropic-sdk-go` and `isaacus-typescript` have one and the others do not, and `isaacus-typescript`'s config has one too. Stainlex keeps whichever a file has.
- **`extra-files`.** The updater sources are now pinned at `ea20bc26` (`src/updaters/generic.ts`, `generic-json.ts`, `generic-yaml.ts`, `composite.ts`, `src/util/json-stringify.ts`) and stainlex follows them. A path entry goes to `Generic`: the first version number on a line with `x-release-please-version`, or on each line from `x-release-please-start-version` to `x-release-please-end`, is replaced (`updaters/generic.ts:19-27`, `:155-190`); the content is split on CRLF or LF line ends and joined with LF; a file with no such marker comes back unchanged with no error, and stainlex raises `Release/ExtraFileNotUpdated` (Warning). An object entry `{type: json, path, jsonpath: $.version}` goes to `GenericJson`: the first version number inside the root `version` string is replaced and the body is re-indented by `JSON.stringify` (`updaters/generic-json.ts:37-58`, `util/json-stringify.ts:17-26`). A `.yml` path also goes to `GenericYaml` first (`strategies/base.ts:486-494`), which changes nothing when the file has no root `version` string (`updaters/generic-yaml.ts:63-79`): a `.yml` whose root mapping (block or flow style, quoted key or not) has a string `version` is refused. A string naming a `.json`, `.yaml`, `.toml` or `.xml` file, any other object type or `jsonpath`, and a config with more than one package are `Release/UnsupportedOption`, since none is observed. Still UNCONFIRMED: the indent `detect-indent` finds in a file that is not uniformly indented (its source is not pinned), and the marker scopes `major`, `minor`, `patch`, `date` and `version-date`, which are left unchanged.
- **`bump-patch-for-minor-pre-major`.** Both `true` and `false` are accepted: F38 lists the field, the observed page records `true` in `anthropic-sdk-python`'s history, and `VersionRulesService` implements both. The observed page's line that keeps `true` as `Release/UnsupportedOption` is superseded (controller ruling, 2026-11-13).

## Update, 2026-11-14: the changelog writer (M6b task 573)

`ChangelogWriterService` writes one release's `CHANGELOG.md` section. The text above is left as written. Where it differs, this note governs.

- **Oracle.** The cache pins no commit messages, only each fixture's `CHANGELOG.md` (hash-checked against `reference.json`). The spec reads each release section back into commits (type from the group, scope, subject, full hash from the link, pull-request number) and checks that the writer reproduces the section byte for byte, the date coming through `IClock`. It therefore proves the rendering (order, spacing, links, escaping, heading), not the grouping, which the replay takes from the file. All 21 newest releases of the seven histories match, and so does every release of the seven that can be replayed. Twelve cannot: four `anthropic-*` releases carry a `, closes #N` after an entry, and eight `anthropic-sdk-python` releases (0.3.4 to 0.3.11) predate Stainless and use release-please's own heading. release-please itself is dropped (it fails pnpm `trustPolicy`), so there is no second oracle.
- **Sort within a group.** Entries sort by the lower-cased text `scope` followed by `subject` with nothing between, so `isaacus-typescript` 0.12.0's `mcpb:` entry falls between two `mcp:` ones and an unscoped `improve` falls between `client:` and `sdk:`. This is fitted to the fixtures: the writer's source is not pinned, so the rule is a stainlex reading (UNCONFIRMED beyond them).
- **Spacing.** One blank line between the breaking list and the first group, two between groups; the breaking list comes first, its notes carry no commit link, and a note whose commit is of a hidden type appears with no group entry (`anthropic-sdk-python` 0.39.0).
- **UNCONFIRMED.** The time zone of the heading's date (UTC here); the order of entries that compare equal and of breaking notes, which follows the input order (the cache holds no git order); a type in no section is left out; a first release has no compare line; a continuation line of a breaking footer is written as the parser gave it; a commit with several `BREAKING CHANGE` footers gets one note per footer, as the pinned `changelog-notes/default.ts:80-88` keeps every note, while how the unpinned commit parser splits footers into notes is not settled; a `#N` in a subject is linked to the repository's issue page, which matches the observed entries while the preset's source is not pinned.

**Note, 2026-11-14 (M6b task 577): the maturity ladder in `release status`.** `MaturityLadderService` places an SDK on the ladder from the lint pass's findings after `diagnostics.ignored`: alpha with any Error or Fatal, `0.0.x` with any Warning, `0.x` with any Note, `1.0.0` when none remain. UNCONFIRMED (the publish docs were not re-fetched): that "unacknowledged" means "not suppressed by `diagnostics.ignored`", and that a Fatal counts as an Error. The release config's own findings (`Release/UnsupportedOption`) count too. `ConventionalCommitService.listCommitsSince` now returns each commit with its full hash, which the changelog links.

## Update, 2026-11-14: the release PR and the title override (M6b task 575)

`ReleasePullRequestService` keeps the release PR. The text above is left as written. Where it differs, this note governs.

- **Two steps.** A forge opens a PR only from a branch that exists, so `planPullRequest` decides the version and renders the head branch's `CHANGELOG.md`, `.release-please-manifest.json` and `extra-files` at it, the caller commits and pushes them, and `publishPullRequest` opens or updates the PR. Committing and pushing the branch belongs to the action's `release` mode (M6 design §3.2.7).
- **Head branch.** An existing `release-please--branches--<release branch>--*` branch is reused (the first in ordinal order), else `release-please--branches--<release branch>--changes--next`, observed for `main` only; another base is UNCONFIRMED. The `releaseBranchPrefix` constant moved from `@stainlex/migrate` to `@stainlex/release`, which migrate imports.
- **Body.** `pull-request-header`, `---`, the changelog section (observed order, [release workflow observed](../03-stainless-reference/release-workflow-observed-v1.md) §3), then a `### Detected breaking changes` list of `symbol: reason`, then a hidden `<!-- stainlex:computed-version X -->` line. Spacing, the break list and the hidden line are stainlex's (UNCONFIRMED). Stainless's footer is not reproduced.
- **Title override.** A title whose version differs from the hidden line's was edited by a person. A valid version above the manifest's wins and stays on later runs; a title that does not fit `pull-request-title-pattern`, is not a semantic version, or is not above the manifest's version (equal included) raises `Release/TitleVersionInvalid` (Error), and the computed version is kept. A kept override below the version the commits now ask for (say `1.4.0` after a later break computes `2.0.0`) is still released, as the person's choice, with `Release/TitleVersionBelowComputed` (Warning) naming the PR and both versions. How Stainless detected an edit is UNCONFIRMED.
- **A missing hidden line is never read as an edit.** The computed version is released and `Release/ComputedVersionMarkerMissing` (Warning) names the PR and says any title override was dropped. The changelog heading cannot tell a person's edit from stainlex's own earlier render, so it is not consulted, and a later break always ships at its computed version. Putting the line back or editing the title again re-applies an override.
- **Extra files.** A file `extra-files` lists that the caller does not supply raises `Release/ExtraFileMissing` (Error), and nothing is planned, so no PR opens with it unbumped. A supplied file the config does not list raises `Release/ExtraFileNotListed` (Note) and is left out.
- **Reviewers.** On every publish, the `codeflow.reviewers` the PR does not already ask are requested, so a request that failed after the PR opened is retried. GitHub drops a reviewer from `requested_reviewers` once they review, so that person is asked again on the next run (UNCONFIRMED whether Stainless did); the local host lists no reviewers, so it prints its "not asked" line on every run (UNCONFIRMED, no Stainless counterpart). The mapping to `.github/CODEOWNERS` noted on 2026-11-11 stays UNCONFIRMED.

## Update, 2026-11-15: the tag and the forge release on merge (M6b task 576)

`ReleasePublicationService` tags and releases when the release PR has merged. The text above is left as written. Where it differs, this note governs.

- **Version.** Read from the merged PR's title by `pull-request-title-pattern` (`ReleaseTitleService.readReleasedVersion`), so a person's title override is what ships. The manifest is not read: a title edit made after the last run leaves it stale. A PR that is not merged, a title with no semantic version, or a changelog with no `## <version> (` section raises `ReleasePublicationInvalidException` (exit 2) and writes nothing.
- **Tag.** `v<version>` under `include-v-in-tag: true`, else `<version>`, pushed straight to the release commit as `<commit>:refs/tags/<tag>` (`GitTagService`): no local tag, no force (P5). A tag the remote holds at another commit raises `ReleaseTagMovedException` (exit 1); stainlex never moves one.
- **Release.** Created after the tag, so a release that failed to create is retried without a second tag push. Notes are the changelog section, heading included; the release is named by its tag. Both choices are UNCONFIRMED against Stainless.
- **Honoured keys.** `targets.*.publish.release.prerelease` sets the release's pre-release flag; `targets.*.publish.github.release_assets` entries, read from disk by the caller, are attached. The service takes both resolved (`prerelease`, `assets`); the caller (the action's release mode) resolves them from the config.
- **Idempotency.** Each step looks first: a run that finds the tag, the release and its assets writes nothing. `IRelease` gained `assetNames`, so an upload that failed part-way is completed by the rerun (upload by file name; a changed file of the same name is not re-uploaded). A host with no forge returns no release and the tag alone stands.

## Update, 2026-11-16: the action's release mode (M6b task 591)

The action's `release` mode runs in the SDK repository and joins 575 and 576. The text above is left as written. Where it differs, this note governs.

- **Events.** A push to `next` (or a run with no event file) keeps the release PR current. A `pull_request` `edited` event on a `release-please--branches--*` head whose `changes.title` is present does the same, so a person's title override re-renders the branch at that version (acceptance 2). A `closed` event with `merged: true` into the release branch tags `merge_commit_sha` and creates the release. Anything else writes nothing. The payload fields are named in the pinned webhook schemas (`github/rest-api-description` at `e4d3628f`: `webhook-push`, `webhook-pull-request-edited`, `webhook-pull-request-closed`); the event names and activity types in the workflow are UNCONFIRMED.
- **Where the settings come from.** An SDK repository holds no `stainless.yml`, so the workflow names it with `config_path`. The target is the one whose `production_repo` names the repository the run is in (`GITHUB_REPOSITORY`, ignoring case and `#branch`); none or more than one is refused. From it: `publish.release.branch`, else the `#branch` of `production_repo`, else `main`; `publish.release.prerelease` (default `false`); `publish.github.release_assets`, read from the checkout (a bare path is shown by its file name, both UNCONFIRMED; a path outside the repository or a missing file is refused); and `codeflow.reviewers`. The build still raises `Config/NotYetHonoured` for these keys, because the build does not read them.
- **Where the release files come from.** `release-please-config.json`, the manifest and `CHANGELOG.md` from the release branch, where the last release landed; each `extra-files` entry from `next`, whose tree the head branch carries. A stainlex choice, UNCONFIRMED: release-please's manifest reader is not pinned.
- **The head branch.** The planned files are committed on top of the head branch (with `next` as a second parent when `next` moved past it), never force-pushed (P5). Release-please rebuilds the branch and force-pushes it; the stacked history is stainlex's, UNCONFIRMED. A branch that moved meanwhile raises `Release/HeadBranchMoved` (Error) and the PR is left as it is. A tree the branch already holds is not committed again.
- **A `null` plan.** Nothing is pushed or published; an Error in the collector (such as `Release/ExtraFileMissing`) is reported and fails the job under `fail_on`.
- **No loop.** `publishPullRequest` no longer updates an open PR whose title and body already match, because each update is an `edited` event that starts the workflow again. A rerun on unchanged state writes nothing to the forge.
- **Breaks.** The release PR lists no detected breaks: F41's findings live in the API repository's build, not in the SDK repository.
- **The workflow.** `apps/action/templates/release-workflow.yml`, copied into the SDK repository, owns `push` to `next` and the `edited` and `closed` pull request actions; the generated `release-doctor.yml` and `detect-breaking-changes.yml` list no `types:` and the publish workflows run on `release: published`. It passes a `STAINLEX_RELEASE_TOKEN` secret, not `GITHUB_TOKEN` ("CI identity").

- **Which commits, after a release (fix round 1, coordinator ruling, 2026-11-16).** The release PR body's hidden line records the `next` commit the PR was planned from: `<!-- stainlex:computed-version X planned-from <sha> -->`. The run after a release finds the merged release PR whose title carries the manifest's version and lists `next`'s commits after that commit, not after the tag, so a squash merge (whose tag `next` never contains) and a merge commit list the same commits. With no such PR or no recorded commit (a release made before stainlex), the tag range is used and `Release/PlannedFromCommitMissing` (Warning) is raised. The head branch is built from that same commit. A stainlex mechanism, UNCONFIRMED against Stainless.
- **A malformed `stainless.yml`.** Its located Fatal is reported in the run's findings, and the run stops.

- **The head branch contains the release branch (fix round 2, 2026-11-21).** Each commit on the head branch also has the release branch's tip (read once per run, the same tip the manifest and `CHANGELOG.md` are read at) as a parent when neither the head branch nor `next` contains it. The PR's merge base is then the release branch's tip, so after a squash merge, or a merge whose head branch was deleted, the next release PR no longer conflicts on the manifest and `CHANGELOG.md`. The tree is still `next`'s with the files replaced, so a commit made only on the release branch is undone by the merge: the release branch receives only release PRs. Still never force-pushed (P5).
- **A recorded commit `next` does not contain.** When the merged release PR records a commit the clone does not hold or `next` does not contain (a rewritten `next`), the commits are listed from the tag and `Release/PlannedFromCommitUnreachable` (Warning) is raised.
- **Release assets.** Each `publish.github.release_assets` path is read from the merge commit's tree through git, never from the checkout, and must be a regular file there: a symlink, wherever it points, a directory, a missing file and a path outside the repository are refused (exit 2).
- **Release branch.** Picked by `resolveReleaseBranch` (`@stainlex/config`), F38's order shared by every reader: `publish.release.branch`, then the `#branch` of `production_repo`, then `main`.
- **Detected breaks (seam).** Release mode passes `source.breaks` from an `IReleaseBreakFinder`, asked for the surface at the manifest version's release tag (a squash merge leaves the tag's tree as released) against `next`, for the repository's target with the config's `diagnostics.ignored` rules. The detection is task 578's `ReleaseBreakDetectionService`. A target with no surface reader gets no silent empty list: `Breaking/DetectionNotRun` (Warning, F41) names it; until 578 is merged and bound, every run raises it.
- **Concurrency.** The workflow's `concurrency` is on the job, so a run its condition skips joins no group, and only a merged release PR joins the `publish` group, with `cancel-in-progress: false` and `queue: max` (UNCONFIRMED, as 589's push workflow).

- **Commits only on the release branch (fix round 3, coordinator ruling, 2026-11-21).** Before the release PR is planned, the commits the release branch holds that `next` does not are listed. A release commit (its subject a release title, with or without GitHub's ` (#N)` squash suffix) and a merge that brought one in are the release's own; any other commit (a hotfix pushed straight to the release branch) raises `Release/ReleaseBranchDiverged` (Error) naming each one, and nothing is planned, pushed or published, because merging a PR built from `next` would undo it (P5). They are never merged automatically: the user brings them into `next` first. Telling release commits apart by title is a stainlex rule, UNCONFIRMED.
- **A fork's branch never passes the gate.** A release PR's head branch must also be in the repository the run is in (`pull_request.head.repo.full_name`, the pinned `repository` schema, compared ignoring case), in the mode and in the workflow's job condition.
- **The released PR, deterministically.** When several merged release PRs carry the manifest's version, the one with the greatest `number` is used, never the first the API lists.
- **No config read for a no-op event.** Another PR, a fork's PR, a release PR closed unmerged, a body-only edit and a push to another branch end before `stainless.yml` is read, so a broken config cannot fail them.
- **File modes.** A file the head branch replaces keeps the executable mode `next` gives it.
- **Detected breaks, wired (fix round 3, after task 578 merged).** The break finder is `ReleaseBreakFinderService` over 578's `ReleaseBreakDetectionService`, with the TypeScript, Python and Go surface readers and compatibility rules `stainlex diff --breaking` uses; the config's target name picks the reader (`node` reads as `typescript`). `Breaking/DetectionNotRun` is raised only for a target with no reader.

## Update, 2026-11-21: a detected break makes the bump breaking (M6b task 578)

`ReleasePullRequestService.planPullRequest` now reads the release source's `breaks`, the breaks F41 detected, when it computes the version, as the "Version rules" bullet and acceptance 5 ask. The text above is left as written. Where it differs, this note governs.

- **The bump.** When `breaks` is not empty, every commit in the range counts as breaking for the bump alone: major from `1.0.0`, minor before it under `bump-minor-pre-major`, whatever the commit messages say. A range with no commit of a changelog-visible type still releases nothing.
- **The changelog.** It is written from the commits as written, so a detected break adds no `BREAKING CHANGES` note. The break is listed under `### Detected breaking changes` in the PR body; an acknowledged break's reason reaches the changelog through the `BREAKING CHANGE` footer `CommitMessageService` writes (task 574).
- **UNCONFIRMED.** Stainless's advanced release management annotated the release PR with detected breaks (Enterprise, no config key); how its version followed a break the commit message did not mark is not pinned. The rule here is F38's own text.

## Update, 2026-11-16: the release keys stop raising `Config/NotYetHonoured` (M6-H)

The action's `release` mode (task 591) is the caller the 2026-11-15 note names: `ReleaseTargetService` reads the release keys of the target whose `production_repo` names the repository. So `codeflow.reviewers` (requested on the release PR, task 575) and `targets.*.publish.release.prerelease` (the forge release's pre-release flag, task 576) are honoured, and lint no longer reports them. `build` does not read them; release mode is the only place they mean anything. The text above is left as written.

`targets.*.publish.release.branch` stays `Config/NotYetHonoured`. Release mode reads it in this page's order (the key, then `production_repo`'s `#branch`, then `main`) and `stainlex preview` reads it for its base (TypeScript, then Python), but `build --integrate` starts the release branch of a new SDK from `#branch` else `main` ([F37](f37-custom-code-preservation.md)), and `diff --sdk-repo` falls back to `main` ([F41](f41-breaking-change-detection.md)). One config could then name two release branches. It is honoured once both read the key in this order.

## Update, 2026-11-16: `publish.release.branch` is honoured (M6-H, round 2)

This supersedes the second paragraph of the note above. `resolveReleaseBranch` (`@stainlex/config`) is the one release-branch resolver, in this page's order: `targets.<target>.publish.release.branch`, then `production_repo`'s `#branch` (an empty one counts as none), then `main`. The order is this page's Must-do; that Stainless applies it is UNCONFIRMED. `build --integrate` ([F37](f37-custom-code-preservation.md)) and the `diff --sdk-repo` baseline ([F41](f41-breaking-change-detection.md)) call it, and the release mode (task 591) adopts it when it merges; its own resolution already follows the same order. `stainlex preview` reads the key alone, for `typescript`, `python` and then `go`, falling back to `origin/HEAD`: it runs in the config's repository, where `#branch` and `main` name the SDK repository's branches. So `targets.*.publish.release.branch` no longer raises `Config/NotYetHonoured`.

## Update, 2026-11-28: status after M6b (M6 task 598)

The front matter moves from `specified` to `in-progress`; what stays open is in `open_in_later_phase`. The text above is left as written.

- **Acceptance 1 to 5 pass on TypeScript.** `test/e2e/m6-f38-release.e2e.spec.ts` (task 578, merged `32d687bf`) runs `f38-acceptance-1` to `-5` on real fixture histories and the scripted GitHub API, with `f41-acceptance-3` and `-5`. The changelog row (4) also matches the pinned oracle of task 573.
- **Built, by task.** Conventional Commits and the version rules (571, `3d308bda`), the release-please files and `extra-files` (572, `270b28a8`), the changelog writer (573, `c8a78643`), commit messages from the SDK-model diff (574, `05654683` `f38e84d4`), the release PR and the title override (575, `66ab54db` to `57e0e4a0`), the tag and forge release on merge (576, `35942019`), `release status` (577, `82759b37` `364cf714`), the detected-break bump (578), and the action's `release` mode (591, `ba9755e0`). The release-branch order is `resolveReleaseBranch` (M6-H, `08a78320`).
- **No release-please dependency.** The files and rules are stainlex's own, read from the sources pinned at `ea20bc26` ([stack decisions v4](../07-implementation/stack-decisions-v4.md) S5, ON-36, ON-43). The changelog oracle is the pinned release histories only; the cost is that there is no second, live oracle.
- **597-P (new).** Task 597's dry run found that the release PR does not bump the version in a Python SDK's `pyproject.toml`: it is a TOML extra file, and the updaters cover JSON and the generic marker form. This blocks a real Python release as soon as the Python writer ships. Owner: 597-P.
- **577-B.** `release status` ignores detected breaks (task 578's carry), so on a break it can print a smaller next version than the release PR opens.
- **Python and Go.** `ReleasePullRequestService` and `ReleasePublicationService` are language-neutral, and the action's release workflow installs the toolchains an enabled Python or Go target needs (591), but no Python or Go history is run end to end until task 520 promotes both writers.

## Update, 2026-11-28: 597-P and 577-B closed

- **597-P: `pyproject.toml` in the release PR.** `extra-files` accepts a second object form, `{type: toml, path, jsonpath: $.project.version}`. release-please accepts the `toml` type with a `jsonpath` (`strategies/base.ts:448-454@ea20bc26`, and a bare `.toml` path goes to `GenericToml('$.version')` first, `:495-503`), but its `GenericToml` updater is not among the pinned sources and no observed SDK lists a TOML file, so the behaviour below is stainlex's own and UNCONFIRMED against it. It is minimal: the first version number in the first `version = "..."` line of the `[project]` table is replaced and every other byte, line ends included, is kept (so it does not split on CRLF as `Generic` does). A file with no `[project]` table, no such line (a `dynamic` version) or no version number in the value comes back unchanged with `Release/ExtraFileNotUpdated` (Warning). Any other `jsonpath` for `toml`, and a bare `.toml` string, are still `Release/UnsupportedOption`. The `toml` entry is opt-in: stainlex bumps `pyproject.toml` only when the config lists it. Stainless's own Python configs list `_version.py` only (release workflow observed, §2), yet every cached Python SDK's `pyproject.toml` carries the released version (`anthropic-sdk-python-0.90.0` line 3 and six others), so the bump is observed and its mechanism is not: release-please most likely bumps it implicitly for `release-type: python` (UNCONFIRMED, `strategies/python.ts` is not pinned), and the root `package.json` for `release-type: node` the same way. Neither implicit bump is implemented, so an adopted SDK with an unchanged config still opens a release PR with a stale `pyproject.toml`; that is the open criterion 597-Q above. The success criterion 7 Python case lists the entry, and its version check reads the released `pyproject.toml`; the case still skips while the writer's `releaseState` is `preview`.
- **577-B: `release status` counts detected breaks.** It finds them with the finder release mode uses (`IReleaseBreakFinder`, now in `@stainlex/core`, over task 578's `ReleaseBreakDetectionService`): the surface at the manifest version's tag against `HEAD`, with the config's ignore rules, for the target whose `production_repo` names the `origin` repository (`findTargetsNamingRepository`, shared with release mode). A break marks the bump breaking through `VersionRulesService.applyDetectedBreaks`, the one rule the release PR also uses, so the two print the same next version. When no target, or more than one, names the repository, or the target has no surface reader, `Breaking/DetectionNotRun` (Warning) is raised; it is listed with the findings and counts for `--fail-on`, but not for the maturity position. This is a behaviour change: `release status --fail-on warning` now fails for any config with no `production_repo` on exactly one target, whose fix text says to set it. Detection runs only when there are commits since the tag, and it needs the target's toolchain (`python` or `go`) on the machine, since it runs the surface reader; a missing toolchain or an unreadable tag tree surfaces as `ToolchainNotFoundException` or `SurfaceExtractionException`, as in release mode. UNCONFIRMED stainlex choices: `HEAD` as the head revision (as for the commits), and keeping the finding off the ladder. The JSON report and its schema are unchanged: the detected symbols are not listed, only their effect on `nextVersion`.

## Update, 2026-12-05: 597-Q closed, the implicit version files

release-please's `python` and `node` strategies bump files with no `extra-files` entry. The pin now holds `strategies/python.ts`, `strategies/node.ts` and their updaters, so the list is confirmed and cited in [release-please implicit version files](../03-stainless-reference/release-please-implicit-version-files-v1.md): `package.json`, `package-lock.json`, `npm-shrinkwrap.json` and `samples/package.json` for `node`; `pyproject.toml`, `setup.cfg`, `setup.py`, the package `__init__.py` and every `version.py` for `python`.

- **Built.** `ImplicitVersionFilesService` bumps them in `ReleasePullRequestService` from `source.implicitFiles`, so an adopted SDK with an unchanged config opens a release PR with them current. A file that is also an `extra-files` entry is bumped by the implicit update first and the entry second, as release-please merges one path's updates in order (`updaters/composite.ts:44@ea20bc26`), and is written once. The action's release mode reads the candidate paths from `next`'s tip.
- **UNCONFIRMED, not written.** The TOML edit's layout (`util/toml-edit` is not pinned, so the 597-P rewrite is used, for `[tool.poetry]` too, and a `pyproject.toml` with no `version` line is left as it is where release-please throws), `changelog.json`, the Python `component` fallback for the package name, and the `go` strategy.
- **597-R (new).** The action does not read a Python SDK's `version.py` files: the `repo` package has no recursive tree listing to find them (`strategies/python.ts:123-138`). The planner bumps any it is given. Owner: F38. Closed the same day, see below.

## Update, 2026-12-05: 597-R and 597-S closed

- **597-R, `version.py` in the release PR.** release-please's `python` strategy bumps every `version.py` in the repository (`strategies/python.ts:123-138@ea20bc26`), so the action's release mode now hands the planner each one in `next`'s tip. The `repo` package gains a recursive file listing, `GitPathHistoryService.listFilesAt` (`git ls-tree -r -z --name-only`, read from the clone at `next`'s tip like every other release file; never a partial list: an over-long listing raises `GitFileTooLongException`). A forge-side listing (GitHub's trees API, GitLab's repository tree) was built and then removed, because release mode always has the clone and nothing else would call it.
- **597-S, adoption and release share one implementation.** `AdoptionReleasePathService` no longer carries its own `package.json` and `pyproject.toml` rewrite: it bumps the files of a tree (T1, and both drift comparison trees) through `ImplicitVersionFilesService`, then the `extra-files` entries, a file in both bumped implicit first and entry second as the release PR does. Adoption therefore now also bumps, for `node`, the lock files and `samples/package.json`, and for `python`, `setup.cfg`, `setup.py`, the package `__init__.py` and every `version.py`, with `pyproject.toml` falling back to `[tool.poetry]`, as a release does. Only tracked files are searched for `version.py`, as a release lists tracked files: those of G0's tree, so an untracked directory such as `node_modules` or `.venv` is never bumped, and a `version.py` the regeneration adds that G0 does not track is left as generated.

## Update, 2026-12-06: release continuation on an adopted repository (M7 task 642)

Acceptance 3 is checked on hypeman-ts after a real `stainlex adopt --push` (constructed layout, see [F46](f46-stainless-migration.md) note of 2026-12-06): from the manifest's `0.2.2` the release PR is `release: 0.2.3`, never `0.1.0-alpha.1`; `release: 0.3.0` on a `feat`, and still `0.3.0` on a `feat!` before 1.0.0; from `1.0.0` a `fix` is `1.0.1`, a `feat` `1.1.0` and a `feat!` `2.0.0` (acceptance 1). `test/parity/m7-release-continuation.spec.ts`.

**Note (2026-12-06, M7 task 644 review): the `build` mode commits an endpoint addition as `chore`.** Recorded only, not fixed here. On hypeman-ts and lumaai, success criterion 7's spec change (one new endpoint) through the action's `build` mode lands on `generated` and `next` as `chore: update generated SDK`, the fixed text of `i-build-request.ts`. The release PR then plans a patch (0.2.3, 1.18.3), not the `feat` minor the change calls for. This goes against [F38](f38-versioning-and-release.md)'s rule that commit messages are derived from the SDK-model diff (F38 lines 57 and 69, task 574's `CommitMessageService`) and its bump rules (lines 116 and 117). The cause is that only the `merge` mode wires a `commitMessageSource`: `build --integrate`, which the `push` flow runs when no pull request was previewed, does not. **Open (owner: M7 follow-up: F40 build-mode CommitMessageService wiring).**

## Update, 2026-12-06: the action's `build` mode computes its commit message (M7 follow-up: F40 build-mode CommitMessageService wiring)

Task 644's review (finding 3) found that the action's `build` mode committed every generated change with the fixed `chore: update generated SDK`. A `chore` bumps patch (note of 2026-11-13: every type other than `feat` and a break bumps patch, `versioning-strategies/default.ts:70-105@ea20bc26`), so a spec change that adds an endpoint released a patch where the "Commit messages for generated changes" bullet above, which derives the message from the SDK model diff, gives a `feat` and a minor. Only `merge` supplied that message. The text above is left as written; this note records how `build` now honours it.

- **The message.** Each generated commit carries the message task 574's `CommitMessageService` writes from the SDK-model diff between the checkout's first parent and the checkout. `build` and `merge` share one `CommitMessageFromDiffService`, which `merge` uses for a target with no edited block. An added method gives `feat(api): api update`, a minor; removed or changed methods or defaults give `fix(api): api update`, a patch; an acknowledged break adds the `!` and its `BREAKING CHANGE` footer. The body lists the methods. `multiple_commit_messages` decides, as for `merge`, whether each SDK gets its own message.
- **Which default string (fix round 1).** The sources disagree on Stainless's default. [Platform and workflow](../03-stainless-reference/platform-workflow.md) line 232 [AI] and [raw 06](../99-method/raw/06-spec-targets-workflow-research.md) lines 439-440 [AIC] give `feat(api): api update`, the fallback when AI commit messages are off; raw 06 lines 432-433 [AUTO] give push builds' default as `feat(api): update api`. Stainlex writes `feat(api): api update` because the pinned changelogs' entries read `**api:** api update`, which matches it. Both strings are `feat`, so the version bump is the same. The choice is UNCONFIRMED.
- **An empty diff is a `feat`.** A spec change with no effect on the SDK model, such as a description, gives `feat(api): api update` (574's rule), so it plans a minor. The pinned changelogs (`test/reference/.cache/*/CHANGELOG.md`) mostly agree that a release whose only feature is `**api:** api update` is a minor: lumaai-python 1.2.0, 1.3.0, 1.6.0 to 1.12.0 and 1.16.0, and knock-go 1.2.0 to 1.5.0. lumaai-python 1.8.1 and 1.8.2 are patches holding only that entry. The changelogs cannot show whether those commits had an empty model diff, so the empty-diff case stays UNCONFIRMED.
- **The base.** The checkout's first parent. On a merge commit that is the base branch before the merge, so the whole pull request is described; on a direct push of several commits only the tip's change is (a known limitation, a stainlex choice, UNCONFIRMED). A shallow checkout without the parent fails before anything is committed with `buildBaseMissing` (exit 2), naming `fetch-depth: 2`: the generated push workflow already fetches two commits and the GitLab template the whole history. A full checkout of the repository's first commit, which has no parent, keeps the fixed text and raises the `Action/CommitMessageNotComputed` Note ([F4](f04-diagnostics.md)). A diff whose parent side does not build (a target either side refuses fails the whole diff, as on a push that fixes a broken config) keeps the fixed text too, so the generated commit still lands, and raises the same code as a located Warning naming F41's break detection as the guard ([F40](f40-preview-builds-and-ci.md), note of 2026-12-06, fix round 1). Both are stainlex choices, UNCONFIRMED. A run that builds no target computes nothing.
- **Not changed.** The CLI's `build --integrate` still writes the fixed text: it has no base revision. Messages edited in the preview comment still reach `generated` and `next` through `merge` ([F40](f40-preview-builds-and-ci.md) acceptance 5).
- **Effect on release numbers.** In task 644's flow (one spec change that adds an endpoint, through `build`), the release after the spec change is `release: 0.3.0` from hypeman-ts's `0.2.2` and `release: 1.19.0` from lumaai-python's `1.18.2`, tagged `v0.3.0` and `v1.19.0`, where the fixed `chore` gave `0.2.3` and `1.18.3`. `test/e2e/m7-releases-flow.e2e.spec.ts` asserts them since the merge of the integration tip `218362f5`. Task 642's release continuation is unaffected: its commits are written to `next` directly, not through `build`.
- **Tests.** `apps/action/src/services/build-mode.service.spec.ts` (the message per diff, the base, the shared message, the shallow refusal, the first-commit and failed-diff Notes, and no diff when nothing was built) and `build-mode.acceptance.spec.ts` (a real push that adds `accounts.delete` commits `feat(api): api update` onto `generated`, which the release rules plan as `0.3.0` from `0.2.2`).

**Note (2026-12-08, M7 close, [D117](../06-decisions/decision-log-phase-2-close.md)).** By the user's decision of 2026-12-06 (triage B-4), success criterion 7, the lumaai release from 1.18.2 and the Python preview pack are accepted as the Python and Go evidence. The per-acceptance Python and Go histories are owned by phase 3. The page stays `in-progress`.

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 1 open entry in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.

**Note, 2026-12-25 (D129, D168).** The Python and Go per-acceptance matrix (D117) is owned by `phase 4`: the lumaai release and the Python preview pack stay the evidence meanwhile.

## Update, 2026-12-26: a Go SDK's release raises its CLI (M10 task 833, D207 R-1, R42)

- **The bump.** After the Go SDK is tagged, its release run commits `fix(deps): bump <module> to v<version>` to `next` of the CLI's repository: `go.mod` and `go.sum` as Go itself writes them in a copy of the CLI (`go mod edit`, `go mod tidy`), so a module the new version requires is there too (ruling R70). The commit is made only if the CLI builds with `-mod=readonly` afterwards. The CLI's own release workflow then opens or updates the CLI's release PR, one patch higher. No PR spans two repositories.
- **The SDK comes first.** Whatever stops the bump is a `Release/CliNotBumped` finding, never a failure of the release: an Error for something to fix, so the run shows red after the SDK is out. A failed checkout of the CLI does not stop the job. The run asks the module proxy for the new version for five minutes at most.
- **Prereleases.** A prerelease of the SDK raises only a CLI that already requires a prerelease (R70); any other keeps its version, with a Note.
- **Setup.** [Release a CLI](../../docs/cli/guides/release-a-cli.md) lists the steps, and the CLI's release doctor checks them. The action's `workflows/stainlex-release-go-cli.yml` checks the CLI out and passes `cli_path`. Its token needs to write to both repositories. Without `cli_path`, or with `go_sdk_version` set, `Release/CliNotBumped` says that the CLI stays as it is.
- **`/vN`.** The release PR moves a CLI to the module path of its version, in `go.mod`, its imports and its README. `build --integrate` reads the CLI's version from its release manifest and the Go SDK's from its `go.mod` and `go.sum`, so both write the same path and versions.
- **Installable.** A CLI that replaces a module, or requires a Go SDK that is not released, gets no release PR (`Release/CliNotInstallable`).

## Update, 2027-01-01: acceptance 1 to 5 on Python and Go histories

This closes the page's open entry (D117). `test/e2e/m6-f38-release.e2e.spec.ts` runs `f38-acceptance-1` to `-5` with one description on a TypeScript, a Python and a Go history (`test/e2e/m6-f38-languages.ts`).

- Each history holds the SDK that `stainlex build` writes for the acme fixture in that language, released at the version the line names.
- For acceptance 1 to 3 the test also reads the released version from the language's own files on the release PR's branch or merge commit: `package.json`; `pyproject.toml` and `src/acme/_version.py`; `internal/version.go`.
- For acceptance 5 the breaks come from F41's reader of that language, between the release tag and `next`.
- F41's own two lines in that file stay on TypeScript.
- **Found and fixed: a TypeScript SDK reported its first version for ever.** `src/version.ts`, whose `VERSION` the SDK sends as `X-Stainless-Package-Version` and in `User-Agent`, had no `x-release-please-version` marker, so no release could change it. It has one now, as `_version.py`, `internal/version.go` and the CLI's `pkg/cmd/version.go` have. That Stainless lists `src/version.ts` in `extra-files` is observed ([release workflow observed](../03-stainless-reference/release-workflow-observed-v1.md) §2); the marker's place on the line is release-please's own form.
- **An existing SDK** gets the marker with its next `build --integrate`, and a version that somebody has put in by hand stays (`build-integrate.acceptance.spec.ts`). The next release pull request then sets it.
- **No `extra-files` entry is needed for the file an SDK reports its version from.** Stainlex writes no release config for a new SDK, so nobody listed that file, and TypeScript, Python, Go and CLI releases all left it at the old version. `ImplicitVersionFilesService` now bumps `src/version.ts` (`node`), every `_version.py` (`python`), `internal/version.go` and `pkg/cmd/version.go` (`go`) when they hold the `x-release-please-version` marker, and leaves them alone when they do not. A listed file is written once. This is stainlex's own: release-please needs the entry. Adoption shares the service.
- **The histories have a new SDK's settings.** The suite commits the config the release guide gives, with an empty `extra-files`, and supplies only the files the release itself asks for. The CLI's release through the action has an empty list too (`apps/action/src/services/cli-release.spec.ts`).
- The suite also checks that no other file of an SDK holds its version.
