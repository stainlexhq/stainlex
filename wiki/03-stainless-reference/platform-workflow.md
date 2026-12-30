---
title: Platform workflow
sources:
  - https://www.stainless.com/docs/quickstart-studio/
  - https://www.stainless.com/docs/quickstart-cli/
  - https://www.stainless.com/docs/reference/workspace/
  - https://www.stainless.com/docs/tools/stainless-language-server/
  - https://www.stainless.com/docs/sdks/test/branches/
  - https://www.stainless.com/docs/sdks/test/preview-builds/
  - https://www.stainless.com/docs/sdks/test/ai-commit-messages/
  - https://www.stainless.com/docs/sdks/publish/automate-builds/
  - https://www.stainless.com/docs/tools/github-member-sync/
  - https://www.stainless.com/docs/llms.txt
  - https://github.com/stainless-api/upload-openapi-spec-action
  - https://github.com/stainless-api/stainless-api-cli
retrieved: 2026-10-28
---

# Platform workflow

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page describes the hosted tooling around Stainless's generator:

- the Studio and the `stl` CLI
- the workspace file and the language server
- config branches, preview builds and the GitHub Action
- AI commit messages, config guessing and spec polling

All of it depended on Stainless's hosted service. Stainlex rebuilds each piece to run locally
([P8](../01-principles/principles.md)).

**Sources.** All retrieved 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [QS] | https://www.stainless.com/docs/quickstart-studio/ |
| [QC] | https://www.stainless.com/docs/quickstart-cli/ |
| [W] | https://www.stainless.com/docs/reference/workspace/ |
| [LS] | https://www.stainless.com/docs/tools/stainless-language-server/ |
| [B] | https://www.stainless.com/docs/sdks/test/branches/ |
| [PB] | https://www.stainless.com/docs/sdks/test/preview-builds/ |
| [AI] | https://www.stainless.com/docs/sdks/test/ai-commit-messages/ |
| [AB] | https://www.stainless.com/docs/sdks/publish/automate-builds/ |
| [GM] | https://www.stainless.com/docs/tools/github-member-sync/ |
| [L] | https://www.stainless.com/docs/llms.txt (also the API reference index) |
| [A] | https://github.com/stainless-api/upload-openapi-spec-action, as summarised in [raw 03](../99-method/raw/03-platform-and-workflow.md) |
| [CLI] | https://github.com/stainless-api/stainless-api-cli |

---

## Studio

The Studio was Stainless's web editor. Stainlex's equivalent is the self-hosted Studio,
[F43](../02-spec/f43-studio.md).

**Layout.** The Studio has three panes [QS]:
- an SDK preview showing structure, snippets and types;
- an editor for both the OpenAPI spec and `stainless.yml`;
- builds and diagnostics.

**Saving and building.**
- Nothing is saved automatically. "Save & build" (or Cmd+S) saves the changes and starts a build.
- The Studio warns before you leave with unsaved changes [B].
- One build does three things [QS]:
  - pushes to the **config repo**;
  - pushes to the **staging repo**;
  - pushes to the **production repo**, if one is linked.

**Diagnostics.**
- The generator always produces output.
- Clicking a diagnostic opens its details and a suggested fix [QS].
- Codes and severities are listed in the [diagnostics catalogue](diagnostics-catalogue.md).

**What the preview does not show.** Custom code ([repo and release](repo-and-release.md)).

**Settings tab.** Holds per-SDK generator version pinning, an Enterprise feature
([pricing](pricing-and-tiers.md)).

## Config branches

Config branches are covered by [F40](../02-spec/f40-preview-builds-and-ci.md).

**Creating and saving** [B]:
- Create a branch from any source branch, or by typing a new name. A branch typed by name is created from
  `main`.
- Branch status is one of: up to date, unsaved changes, or N builds ahead of `main`.
- The Studio does not show when a branch is behind `main`.

**Sharing and installing** [B]:
- A build of the branch can be downloaded. The build log also gives an install command pointing at a
  `pkg.stainless.com` tarball, which is useful for early-access programmes.
- "Copy branch URL" shares the branch with collaborators.

**Rebase and reset.**
- A branch can be rebased on `main` or reset to it.
- If a rebase conflicts, you clone the config repo and resolve it by hand [B].

**Merge to main.**
- Squash-merges the branch with a Conventional Commit message. The message drives the version bump.
- Merges that do not change the SDK get a placeholder commit message.
- The branch is deleted after the merge [B].

**Custom code on branches.**
- Custom code layers as `codegen/<b>`, then `integrated/<b>`, then `<b>`.
- On merge, branch custom code is copied to the parent branch and conflict resolutions are replayed
  ([repo and release](repo-and-release.md)).

## Preview builds and the GitHub Action

**Requirements.** Preview builds need the spec in a GitHub or GitLab repo, changed through pull or merge
requests [PB].

**Authentication.** Either of [PB]:
- the Stainless GitHub App, over OIDC (`id-token: write`);
- a `STAINLESS_API_KEY` secret. This is required on GitLab.

**Workflow.** The Action is `stainless-api/upload-openapi-spec-action` [A], run from
`.github/workflows/stainless.yml` [PB]. On a PR:
- the head builds on Stainless branch `preview/<head ref>`;
- the base builds on `preview/base/<head ref>`;
- a comment is posted on the PR.

**The PR comment shows** [PB][A]:
- per-target status;
- Studio and code links;
- install instructions;
- SDK diffs (this claim comes from a blog post);
- editable commit messages.

**Release builds.** Release builds reuse the latest preview builds [PB].

| Subaction | Purpose [A] |
|---|---|
| `build` | Build on push. Inputs: `branch` (default `main`), `merge_branch`, `base_revision`/`base_branch`, `guess_config`, `config_path`, `commit_message`, `fail_on`, `documented_spec_path` |
| `preview` | Build a PR's head and base on `preview/…` branches and comment on the PR. Supports `multiple_commit_messages` |
| `merge` | Build from the merged `preview/<ref>` after the PR merges |
| `checkout-pr-ref` | Check out the base or head commit (not available on GitLab) |
| `prepare/combine` | Merge several specs into one |
| `prepare/swagger` | Convert Swagger 2 to OpenAPI 3 |

**Outputs.**
- `outcomes` and `base_outcomes`: JSON keyed by language, each entry with an install URL.
- `documented_spec_path` [A].

**`fail_on`.** One of `never`, `note`, `warning`, `error` or `fatal`. Defaults to `error` [A].

## Other ways to trigger builds

- **Push-based.** A workflow (`stainless-push.yml`) builds on every push to `main`. It needs
  `STAINLESS_PROJECT` and the spec path; the config path is optional, for keeping the config in your own
  repo [AB].
- **Polling.** Stainless fetches a stable spec URL every hour. This is set up in the dashboard under Release,
  then OpenAPI spec sync [AB].
- **Third-party.** A community Dagger module uploads the spec and config [L].

## The `stl` CLI

The CLI was generated by Stainless itself, in Go. The docs label it experimental and warn against using it in
automated scripts [QC]. Stainlex's replacement is the `stainlex` CLI, [F42](../02-spec/f42-stainlex-cli.md).

**Install.** Either of:
- `brew install stainless-api/tap/stl`
- `go install …/stainless-api-cli/cmd/stl@latest` [QC][LS]

| Command | What it does [QC][raw 03] |
|---|---|
| `stl auth login` / `status` | Sign in (SSO also works) and show status |
| `stl init` | Wizard that creates or links a project and writes the workspace file |
| `stl workspace init --project` | Set up a workspace |
| `stl preview [--watch]` | Build from local files and show a TUI with progress, diagnostics and links |
| `stl builds create` | Start a build. Flags: `--branch`, `--project`, `--revision`, `--commit-message`, `--target-commit-messages`, `--enable-ai-commit-messages` |
| `stl skills` | Install an agent skill into `.claude/` or `.agents/` (changelog, 2026-03-17) |

**Global flags.**
- `--api-key` (or `STAINLESS_API_KEY`)
- `--format`, `--transform` (GJSON), `--base-url`, `--debug`

**Resource commands.** Commands mirroring the Stainless API resources are likely (UNCONFIRMED) [L]:
- `projects`, plus `branches` (create, retrieve, list, delete, rebase, reset)
- `configs` (retrieve, guess)
- `builds` (list, create, retrieve, compare), plus build diagnostics and target-output download
- `orgs`, `user`
- a project-level `generate_commit_message`

## Workspace file

The workspace file applies to the CLI and the language server. File locations [W]:
- `.stainless/workspace.json` (recommended)
- `stainless-workspace.json` (legacy)

| Key | Meaning [W] |
|---|---|
| `project` | Stainless project name |
| `openapi_spec` | Path to the spec (JSON or YAML), relative to the workspace file |
| `stainless_config` | Path to `stainless.yml` |
| `targets.<name>.output_path` | Where each target's SDK is written |

**Discovery.**
- Tools walk up the directory tree to find the file.
- With no file, they fall back to `openapi.yml`/`openapi.json` plus a `*.stainless.yml` in the current
  directory [W].
- `stl init` lays the files out under `.stainless/` [QC].

## Language server

Stainlex's equivalent is [F44](../02-spec/f44-language-server.md).

**What it brings.** The Studio's IntelliSense to local editors [LS][raw 03]:
- diagnostics;
- completion;
- go-to-definition and find-references between config and spec;
- quick fixes and "ignore";
- code lenses;
- a live view of the transformed spec.

**Editors** [LS]:
- VS Code, from the marketplace;
- Cursor, through Open VSX;
- Neovim, through the npm package `@stainless-api/stainless-language-server --stdio`, rooted at
  `.stainless/workspace.json`;
- Zed, through an extension that was never published.

**Correction to raw 03.** The npm package is scoped. The unscoped `stainless-language-server` package does not
exist on npm.

**Activation.** It activates when a workspace file exists, and it needs the `stl` CLI [LS].

## AI helpers on the platform

**AI commit messages** [AI]:
- Generated in Conventional Commit form, for example `feat(api): …`.
- With the feature off, the message falls back to `feat(api): api update`.
- Switched on by an organisation-level setting.
- Used in three places:
  - Studio branch builds, pre-filled in the merge dialog;
  - preview builds, where the message can be edited in the PR comment;
  - the CLI, through `--enable-ai-commit-messages`, which cannot preview or edit the message.
- The docs page writes `str builds create`, a typo for `stl`.

**Config guess.** On the first build, an LLM drafts `stainless.yml` from the spec. It is exposed as the API's
`configs.guess` and as the Action's `guess_config` input [L][A]. The spec's `info.contact` and `servers` feed
the guess and are not read again afterwards (config reference example). Stainlex's equivalent is
[F9](../02-spec/f09-config-bootstrap.md).

**`guess_config` input (pinned read, 2026-12-06).** Read from the `build` sub-action's `action.yml`, file `build/action.yml` of
`stainless-api/upload-openapi-spec-action` at commit `60a7f887b8f4e4259edaa829551975a9f8ba217b` (SHA-256
`31845ec8285ffc31d1ab29066ee2f7a4ca0a79d7b7285c26d5768cc37c36fe54`), pinned in
`test/reference/upload-openapi-spec-action-60a7f887/reference.json` and fetched by `pnpm reference:fetch` into
`test/reference/.cache/upload-openapi-spec-action-60a7f887-source/build/action.yml` (git-ignored). The input is
`required: false`, `default: false`. Its description says it updates the existing Stainless config file from the
spec and cannot be combined with `config_path`. The README does not mention the input (it points to `action.yml`),
and the README summary [A] lists it under `build` only, so whether the other sub-actions take it is UNCONFIRMED.
Upstream's wording says it updates an existing config, which differs from
[F40](../02-spec/f40-preview-builds-and-ci.md)'s fallback to `stainlex init`; what upstream does when no config
exists is UNCONFIRMED. An earlier draft of this paragraph quoted the file from a direct page fetch; on 2026-12-06 that
read was replaced by the pinned fetch above, and the bytes matched.

**`branch` and `merge_branch` inputs (pinned read, 2026-12-08).** From the same commit and pin, which now also
includes `merge/action.yml` (SHA-256 `ffc3d68a20d454df24996b7ee04c52473e10eaf4a94d6f906a25926962a09b0d`) and
`src/merge.run.ts` (SHA-256 `e8827a66182887035ec25ccfb52a81f6584efb41a7ab08bcfb6c203f76ab1252`), fetched into
`test/reference/.cache/upload-openapi-spec-action-60a7f887-source/`:
- `build/action.yml` lines 69 to 72: `branch` is the Stainless branch the build is created on, `required: false`,
  `default: main`.
- `merge/action.yml` lines 88 to 93: `merge_branch` is the Stainless branch name that was merged, described as
  matching the preview action's `branch` input, `required: false`, defaulting to `preview/` followed by the pull
  request's head ref.
- `src/merge.run.ts` lines 142 to 144: the merge always builds on the Stainless `main` branch (a code comment says
  so, and the call passes `branch: "main"`) together with `mergeBranch`.

What Stainless does to the SDK repository's branches on that merge is not in these files. Stainlex's reading of
`branch` as a config branch and of `merge_branch` as the branch copied into the parent is
[F40](../02-spec/f40-preview-builds-and-ci.md)'s, UNCONFIRMED.

## Organisation management

- **GitHub member sync.** Full-org sync is a paid feature. Members gain access within about a minute, and
  manual invites are then turned off [GM].
- **Enterprise-only.** Team-to-role mapping, SSO through WorkOS, and SCIM (still in development)
  ([pricing](pricing-and-tiers.md)).

## Open items (UNCONFIRMED)

- The full `stl` resource-command list and its flags.
- Whether the Studio UI exposed the Builds `compare` endpoint.
- The complete list of Action inputs: they were read from the README summary, not `action.yml`.
