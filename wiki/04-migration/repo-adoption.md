---
title: Repo adoption — taking over a Stainless-generated production repo
sources:
  - https://www.stainless.com/docs/sdks/configure/custom-code/ (retrieved 2026-10-28)
  - https://www.stainless.com/docs/sdks/publish/ (retrieved 2026-10-28)
  - https://github.com/lithic-com/lithic-node (inspected 2026-10-28)
  - https://github.com/openai/openai-python (inspected 2026-10-28)
  - https://github.com/stainless-api/stainless-api-cli (inspected 2026-10-28)
  - ../99-method/raw/03-platform-and-workflow.md
  - ../99-method/raw/08-migration-research.md
---

# Repo adoption — taking over a Stainless-generated production repo

Stainlex is an open-source SDK generator with the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. **Repo adoption** is how stainlex takes over an SDK repository that
Stainless has been writing to. It rebuilds the repository's `generated` baseline from stainlex output, so
that afterwards `git diff generated..next` still equals exactly the customer's custom code, and the
release history carries on. The command is `stainlex adopt`
([F42](../02-spec/f42-stainlex-cli.md)). The behaviour belongs to
[F46](../02-spec/f46-stainless-migration.md), which builds on the repo model in
[F37](../02-spec/f37-custom-code-preservation.md) and the release model in
[F38](../02-spec/f38-versioning-and-release.md). The invariant comes from
[P5](../01-principles/principles.md).

---

## 1. What a Stainless repo looks like

Stainless kept two kinds of branch in a production repo. `generated` held pure generator output. The
integrated branch (`next` once a production repo was linked, `main` before that) held generated code plus
custom code. Each new generated commit was **cherry-picked** onto the integrated branch. If that
conflicted, Stainless tried an AST merge, and if that failed it opened a merge-conflict PR
**in the staging repo**. Source: https://www.stainless.com/docs/sdks/configure/custom-code/, retrieved
2026-10-28 ([raw 08 §3](../99-method/raw/08-migration-research.md)).

**This has a consequence for adoption.** `generated` is not an ancestor of `next`. The two branches are
separate histories linked only by cherry-picks. "Custom code" is therefore a **tree diff between two
tips**, not a commit range.

### Detection signals

`stainlex adopt` inspects the repo and reports each of these signals:

| Signal | Typical evidence | Required? |
|---|---|---|
| Generated branch (`generated`) | Commits authored by `stainless-app[bot]` | yes |
| Integrated branch | `next` (production linked) or `main` | yes |
| Stats file (`.stats.yml`) | `configured_endpoints`; sometimes also `openapi_spec_url`, `openapi_spec_hash`, `config_hash` | yes (the endpoint count at least) |
| release-please files | `release-please-config.json` with header "Automated Release PR" and title pattern `release: ${version}`; `.release-please-manifest.json` | no |
| Release PR branch | `release-please--branches--main--…` | no |
| Stainless working branches | `codegen/*`, `integrated/*`, `generated--merge-conflict`, `integrated--merge-conflict` | no |
| Scripts | `scripts/{bootstrap,format,lint,mock,test}` | no |
| Workflows | `ci.yml`, `publish-<registry>.yml`, `release-doctor.yml` (runs `bin/check-release-environment`), sometimes `detect-breaking-changes.yml` | no |

### Real repos vary, and adoption must handle each variant

What the public repos showed on 2026-10-28 ([raw 08 §8](../99-method/raw/08-migration-research.md)):

| Variant | Example | What adoption does |
|---|---|---|
| **Plain Stainless.** `.stats.yml` holds only `configured_endpoints`. | lithic-python, lithic-go, anthropic-sdk-typescript | The normal path. The spec and config must be pinned from the export (§3), because the repo has no hashes. |
| **Hashes present.** `.stats.yml` also has `openapi_spec_url`, `openapi_spec_hash` and `config_hash`. | stainless-api-cli | The hashes are checked against the exported spec and config. `openapi_spec_url` points at Stainless storage, so the spec is taken from the export instead. |
| **Partly migrated already.** Release automation runs as a customer-owned bot, and customer-written sync workflows exist. Generated commits still come from `stainless-app[bot]`. | lithic-node: open release PR #729 from `lithic-sdk-release[bot]`, and `stlc-*` workflows | Adopted normally. Customer workflows are custom code and are preserved. The customer's bot becomes the stainlex codegen bot. |
| **Moved to another generator.** There is no `.stats.yml` and a different generator's markers are present. | openai-python: `.castiron.stats.yml`, `castiron/*` and `codegen/castiron/*` branches | Refused with `Adoption/ForeignGenerator` (Fatal). The `generated` tip no longer comes from the exported `stainless.yml`, so no baseline can be rebuilt from it. |
| **Never linked to production.** The integrated branch is `main`, and the code lives only in a staging repo. | n/a | Adopt a mirror of the staging repo (exported before access ends), with `main` as the integrated branch. |

Two further details from the same inspection:

- **The release-branch name differs from earlier notes.** lithic-node's release branch is named
  `release-please--branches--main--components--lithic`. That is not the pattern recorded in
  [raw 03](../99-method/raw/03-platform-and-workflow.md). Detection matches the `release-please--branches--`
  prefix only.
- **Stainless was still committing in September 2026.** lithic-node shows `stainless-app[bot]` commits
  on `generated` as late as 2026-09-18. Adoption must therefore **freeze Stainless before it starts** (§2).

---

## 2. Preconditions (each is checked; failures stop adoption)

1. **Stainless is frozen.** Spec sync and the Stainless GitHub Action are switched off, and the Stainless
   GitHub App has lost write access to the repo
   ([publishing handover](publishing-handover.md)). If `generated` gains a commit after the freeze,
   adoption stops with `Adoption/StainlessBotActive` (Error).
2. **Every generated commit is integrated.**
   - **The check:** `git cherry <integrated> generated` must list no commit marked `+`. A `+` commit has
     not yet reached the integrated branch, which is what a pending merge-conflict PR or a paused
     pipeline looks like.
   - **On failure:** `Adoption/GeneratedNotIntegrated` (Fatal).
   - **The fix:** resolve the conflict PR in Stainless while access lasts. Otherwise, merge the exported
     `integrated--merge-conflict` resolution by hand before adopting.
3. **The inputs are pinned.** Adoption needs the exact spec and config that produced the `generated` tip
   (§3). If it cannot establish them, it raises `Adoption/InputsUnpinned` (Error).
4. **The working tree is clean,** and the integrated branch has not been force-pushed relative to the
   exported mirror.

---

## 3. Pinning the inputs of the last Stainless build

Call the last Stainless commit on `generated` **G0**, and the integrated tip **N0**. G0 was produced from
one spec **S** and one config **C**. Stainlex must regenerate from exactly S and C, or the comparison in
§4 mixes generator change with API change.

S and C are established in this order of preference:

1. **The exported build record.** The Stainless build that produced G0 names its config commit, and its
   spec is in the export ([overview](overview.md)). **UNCONFIRMED:** what build metadata Stainless lets
   a customer export.
2. **`.stats.yml` hashes, where present.** `openapi_spec_hash` and `config_hash` are 32 hex characters,
   which is consistent with MD5. **UNCONFIRMED:** exactly which bytes were hashed (raw or normalised; the
   input or the transformed spec). Stainlex tries the candidates and reports which one matched. A match
   is strong evidence. A non-match raises `Adoption/InputHashMismatch` (Error) and does not disprove the
   inputs on its own.
3. **The endpoint count, always available.** `configured_endpoints` must equal the number of endpoints
   stainlex configures for (S, C). A mismatch raises `Adoption/InputHashMismatch`. A match is weak
   evidence.
4. **The exported transformed spec.** After applying `openapi.transforms` to S, stainlex's result must be
   semantically equal to the transformed spec exported from Stainless. This catches transform
   differences before any code is compared ([F5](../02-spec/f05-openapi-transforms.md)).

If only check 3 passes, the customer must confirm the inputs explicitly with a `reason` that suppresses
`Adoption/InputsUnpinned` ([P6](../01-principles/principles.md)).

---

## 4. Rebuilding the `generated` baseline

### The invariant

> After adoption, `diff(generated, next)` equals `diff(G0, N0)` outside release-managed paths, with
> nothing lost and nothing added. The only exception is hunks that a human resolved in an adoption
> conflict PR.

**Release-managed paths** change through releases, not through custom code. Stainless's custom-code
page says release edits to `CHANGELOG.md` show up in `generated..next` but are not custom code. The
Stainless `generated` branch also carried `chore(internal): version bump` commits. The release-managed
set is:

- `CHANGELOG.md`;
- `.release-please-manifest.json`;
- every file listed in `release-please-config.json` `extra-files` (for example `src/version.ts`,
  `README.md`, `uv.lock`);
- the version field of the package manifest.

Stainlex writes the version taken from `.release-please-manifest.json` into these files on `generated`,
so they do not differ from `next`. It never rewrites `CHANGELOG.md` after adoption.

### The algorithm

```
 generated:  … ── G0 ──────────── G1            G1 = stainlex(S, C), same tree layout, version from manifest
                    \  drift D = diff(G0, G1)   committed ALONE, as one commit, before any new spec
 next:       … ── N0 ──────────── N1            N1 = N0 + D, via the F37 merge chain
```

1. **Record the before state.** Save `C0 = diff(G0, N0)` with release-managed paths excluded.
2. **Regenerate.** Run `stainlex build` at the pinned S and C and a pinned stainlex version. The result
   is tree **T1**.
3. **Classify the drift `D = diff(G0, T1)`.** This is **generator drift**, the difference between
   Stainless's last output and stainlex's first output for identical inputs. Every changed hunk falls
   into one of four classes:

   | Class | Examples | Gate |
   |---|---|---|
   | Cosmetic | Formatting, comments, import order | Accepted |
   | Internal | Private helpers, file layout under internal directories | Accepted, provided parity passes |
   | Scaffolding | `scripts/mock` no longer reading a Stainless-hosted spec URL; workflow changes ([publishing handover](publishing-handover.md)) | Accepted, and listed for review |
   | **Public surface** | Any change visible to SDK users ([output parity](output-parity.md)) | **Blocks adoption** (`Adoption/PublicSurfaceDrift`, Error), unless it is of an accepted kind, below. Fix the stainlex bug or the config, or add a compatibility shim. |

   **Accepted kinds** (the owner's rulings [D277 and D279](../06-decisions/decision-log-phase-2-close.md)). A row of the public surface does not block when:
   - the target's compatibility rules, the ones of [`diff --breaking`](../02-spec/f41-breaking-change-detection.md), judge it additive or neutral:
     a new name, an added optional argument, a wider argument type; or
   - it is one of the four rare breaks of D279: the `requestID` of an error class, the request's ID on `APIPromise`, a type for sending
     (`FooParam` for `Foo`), or the `options` of a Python stream class. Each is recognised by what it is: read as the old form, the same
     rules find no break in it. A row that holds another break too is refused.

   No flag accepts anything else. `Adoption/AcceptedSurfaceDrift` says how many rows are accepted (a Warning when any is a rare break, else a
   Note), and the report, `--format json` (`drift.acceptedItems`) and the pull request list each one by kind, the rare breaks first. What the
   baseline's own tests (check 1) or the requests (check 3) find still blocks, and so does a check that did not run.

4. **Commit G1 onto `generated` as a child of G0.**
   - **The commit:** one commit, tree T1, authored by the customer's codegen bot.
   - **The message:** a Conventional Commit type that does not bump the version, such as
     `chore(internal): adopt stainlex generator`. The body records the stainlex version and the drift
     summary.
   - **Keep G0's history.** Adoption never creates an orphan branch, and never rewrites `generated`.
5. **Integrate D onto `next`** through the normal F37 chain: cherry-pick, then AST merge, then a conflict
   PR. D only touches generator-owned text, so it applies cleanly wherever the customer did not edit
   that text. Where the customer did, the conflict is surfaced **once**, in a single adoption conflict
   PR, and reviewed by a human. The result is **N1**. Nothing is force-pushed.
6. **Verify the invariant two ways.** Both must hold. A failure raises `Adoption/CustomCodeChanged`
   (Fatal), and adoption is rolled back by resetting the two adoption commits locally before anything
   is pushed.
   - **The integrated branch moved by exactly the drift.** `diff(N0, N1)` equals `D`, apart from hunks
     resolved in the adoption conflict PR.
   - **Custom code is unchanged.** `C1 = diff(G1, N1)` with release-managed paths excluded equals `C0`
     as a patch, compared after normalising hunk line offsets (an interdiff of the two patches is
     empty).
7. **Only now pull the new spec.** The next build generates G2 from the customer's current spec. Its
   diff `G1..G2` contains only API change, because both sides are stainlex output.

### Why drift must be isolated this way

The goal is that drift is reviewed exactly once, and never attributed to custom code or to an API
change. Each alternative fails that test:

| Alternative | Why it is rejected |
|---|---|
| Create a fresh orphan `generated` from T1 | `generated..next` would then contain the drift, and the drift would be mistaken for custom code forever after. Cherry-pick history is lost. |
| Rebase `next` onto the new `generated` | Rewrites the integrated branch, which Stainless and stainlex both forbid. Release tags would lose their ancestry. |
| Combine the drift with the first new spec | The drift would show up in the changelog as API change, and a public-surface drift would hide inside a real API change. |
| Skip regeneration and trust the old G0 | The next stainlex build would put the drift into its first API commit, which is the same mis-attribution. |

After step 7, every later regeneration diffs stainlex output against stainlex output, so drift never
reappears. Byte parity with Stainless is not required; public-surface parity is
([D15](../06-decisions/decision-log.md)).

---

## 5. Carrying release state across

Stainlex's release automation ([F38](../02-spec/f38-versioning-and-release.md)) uses the repo's existing
release-please files as its state. It neither resets them nor regenerates them.

- **Version.** The current version comes from `.release-please-manifest.json`, for example lithic-node's
  `0.148.0` or openai-python's `3.40.0`. The next version is computed from that version and the
  Conventional Commits since the last release tag. The adoption commit is `chore`, so on its own it does
  not bump the version.
- **Config.** `release-please-config.json` is preserved verbatim and honoured. On lithic-node and
  openai-python that config sets:
  - tag shape: `include-v-in-tag`, `include-component-in-tag: false`;
  - pre-1.0 bump rules: `bump-minor-pre-major`, `bump-patch-for-minor-pre-major`;
  - prerelease versioning, where configured;
  - PR presentation: the header and the `release: ${version}` title pattern;
  - changelog sections, with test and ci hidden;
  - `extra-files`.

  Any field stainlex does not implement raises an Error rather than being ignored.
- **Tags and releases.** Existing tags and GitHub Releases are left untouched. The first stainlex
  release's tag continues the same sequence.

*Note (2026-12-04, M7 task 628, fix round 1).* The sentence "The adoption commit is `chore`, so on its own it does not bump the version" does not hold for the observed configs. Their `changelog-sections` list `chore` (Chores) without `hidden` (release workflow observed §2, `an-py release-please-config.json:14-61@40155da`, "identical in all eight"). In release-please, a release exists when the changelog would not be empty (`strategies/base.ts:331@ea20bc26`), and any non-feature, non-breaking type bumps patch (`versioning-strategies/default.ts:70-105@ea20bc26`, [F38 note](../02-spec/f38-versioning-and-release.md)). Reading "would not be empty" as "a commit of a visible type is present" is stainlex's inference and is UNCONFIRMED, because the preset that renders the changelog is not pinned. So with such a config, stainlex's planner plans the adoption commit alone as a patch release (`1.4.0` → `1.4.1`), listed under Chores. `adopt`'s acceptance spec asserts this, beside the `fix` case. The version files are still untouched by adoption itself. Only the next release PR includes the commit. The text above is kept.

### Open PRs at adoption time

| PR state | Action |
|---|---|
| **Open release PR with unreleased changes** (`release: X.Y.Z`) | Preferred: merge and publish it through the existing pipeline **before** freezing Stainless, so adoption starts from a released state. Otherwise close it; stainlex's release automation reopens an equivalent PR from `next` with the same commits and version. |
| **Release PR open for more than 60 days** | Stainless paused codegen in this state (evidence: a bot note on a Gitpod SDK release PR, [raw 03 §3](../99-method/raw/03-platform-and-workflow.md)). Stainlex does not pause on age. It raises `Adoption/StaleReleasePr` (Warning), because commits may have piled up unreleased. |
| **Open merge-conflict PR** (staging repo, branches `generated--merge-conflict` / `integrated--merge-conflict`) | Must be resolved before adoption (§2, precondition 2). If access to Stainless has already ended, resolve it from the exported mirror of the staging repo. |
| **Release PR from a customer-owned bot** (the lithic-node pattern) | Kept. That bot becomes the stainlex release identity. |

---

## 6. Retiring `stainless-app[bot]`

This happens after adoption is verified. Freezing the bot (§2, precondition 1) happens earlier.

1. **Remove the app's access.** Uninstall the Stainless GitHub App, or remove the repo from its access
   list, and remove it from branch-protection and ruleset bypass lists.
2. **Archive and delete Stainless's working branches.** Tag `codegen/*`, `integrated/*` and the
   merge-conflict branches under `archive/stainless/…`, then delete the branches.
3. **Remove Stainless secrets.** Delete `STAINLESS_API_KEY`, and any Stainless OIDC trust, from the API
   repo, along with the `upload-openapi-spec-action` workflows such as `stainless-push.yml`. Replace
   them with the stainlex CI action ([F40](../02-spec/f40-preview-builds-and-ci.md)).
4. **Re-point publishing.** Point the publish workflows and trusted publishers at the customer's own
   release identity ([publishing handover](publishing-handover.md)).
5. **Keep the history.** Leave `stainless-app[bot]` commits in history; they are never rewritten.

---

## 7. Diagnostics raised by adoption

| Code | Severity | Raised when |
|---|---|---|
| Adoption/NotStainlessLayout | Fatal | No `generated` branch, or no integrated branch. |
| Adoption/ForeignGenerator | Fatal | Another generator's markers are present (for example `.castiron.stats.yml`). |
| Adoption/StainlessBotActive | Error | `generated` moved after the freeze, or the Stainless App still has write access. |
| Adoption/GeneratedNotIntegrated | Fatal | `git cherry` shows generated commits that have not reached the integrated branch. |
| Adoption/InputsUnpinned | Error | The spec and config for G0 cannot be established. |
| Adoption/InputHashMismatch | Error | A `.stats.yml` hash or the endpoint count disagrees with the pinned inputs. |
| Adoption/PublicSurfaceDrift | Error | Generator drift changes the public surface in a way that can break ordinary code. |
| Adoption/AcceptedSurfaceDrift | Warning, Note | Generator drift changes the public surface in accepted ways, listed by kind. |
| Adoption/CustomCodeChanged | Fatal | The custom-code invariant (§4, step 6) does not hold. |
| Adoption/StaleReleasePr | Warning | The open release PR is more than 60 days old. |

---

## 8. Acceptance

- **Lithic baseline.** Adopting a mirror of `lithic-com/lithic-node` at its last Stainless `generated`
  commit, with that commit's spec and config, yields:
  - a drift classified with no public-surface hunks;
  - an empty interdiff between `C0` and `C1`;
  - its customer workflows (`stlc-*`, `release-please.yml`) unchanged on `next`.
- **Note (2026-11-10, M7 task 601; appendix §E).** The "Lithic baseline" criterion is re-owned: the Lithic spec is unrecoverable
  (0 of 12 sampled spec URLs on Wayback) and no config is public, so the M7 tier A pair (hypeman-go and isaacus-python)
  carries it. The text above is unchanged.
- **Foreign generator refused.** Adopting `openai/openai-python` stops with `Adoption/ForeignGenerator`.
- **Next release is not a major.** After adoption, the next release PR proposes the manifest version
  bumped only by the Conventional Commits that followed it.

- **Note (2026-12-06, M7 task 646): what was built, and what differs from this page.** Sources: the F46 notes of
  tasks 619 to 626 and 641, and [M7 design §3.3](../07-implementation/phase-2/m7-design-v1.md).
  - **Rung 4 (§3).** It runs only for a repo whose `.stats.yml` has neither hash, given `--config-repo`. It reads the
    config repository's `stainless/workspace.json`, else `.stainless/workspace.json` (stainlex's choice from two
    observations, UNCONFIRMED), and takes the commits that change `stainless_config` or `openapi_spec` after G0's
    first parent and up to G0 by committer time, inclusive. Exactly one is **date-paired**, and only when rung 3
    passed and that commit's blobs are the candidate's; zero or several fail the rung. Without `--spec` and
    `--config` that one commit is measured as its own candidate inside the scratch clone. `Adoption/InputsUnpinned`
    stays raised until a `diagnostics.ignored` entry with a `reason` suppresses it, and T1 is never built from
    unconfirmed inputs.
  - **The scratch clone (§4).** `adopt` works in `.stainlex/adopt/<repo-name>/` under where stainlex ran: `git init`,
    one fetch of every ref, no remote, so nothing can push back. It is refused (exit 2) when it already exists or
    when stainlex runs inside the adopted repository. It is kept only when T1 was written; deleting it is the
    rollback before `--push`.
  - **G1 and the fast-forward deviation.** ON-13 item 2 chose the scratch clone and accepted one deviation: `--push`
    writes G1 to `generated` as a fast-forward, as the bot did, and only N1 is proposed as a pull request
    (`stainlex/adopt` into the integrated branch). A PR merge would make G1 a merge commit and break "G1 is a child of
    G0". It is built (task 626) and is controller-accepted under ON-13, pending the user's review: ON-13 was a controller
    decision on the user's overnight delegation, and no user ratification of this item is recorded in the sources read.
  - **G1's trailers.** G1 is one commit whose only parent is G0 and whose tree is T1, titled `chore(internal): adopt
    stainlex generator`, with three trailers: `Stainlex-Generator`, `Stainlex-Spec-Hash` and `Stainlex-Config-Hash`
    (the raw-byte MD5s rung 2 compares). N1, the cherry-pick of G1 onto the integrated branch, keeps that message
    and adds `Stainlex-Generated-Commit: <G1>`.
  - **A run that writes no T1** raises `Adoption/NoRegeneratedTree` (Error) and exits 1, instead of reporting success.
