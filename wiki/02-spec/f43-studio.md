---
id: F43
title: Studio (self-hosted)
status: specified
area: platform
phase: 4
depends_on: [F4, F37, F40, F41, F42, F44]
stainless_keys: []
---

# F43 — Studio (self-hosted)

**Area: platform · Phase 3 · Stainless parity: full for the editor, preview, builds and branches**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is the **Studio**: a web UI, run by the user on their own machine or server, for
editing the config and spec with live diagnostics, previewing the SDKs those edits produce, and running
builds and config branches. It ships in v1 ([D4](../06-decisions/decision-log.md)). It is a front end
only: every action calls the same pipeline as the CLI ([F42](f42-stainlex-cli.md)) and adds no behaviour
of its own ([P8](../01-principles/principles.md)).

**Must do**
- **Start.** `stainlex studio` serves the UI on localhost; it needs no account and sends no telemetry
  ([D7](../06-decisions/decision-log.md)).
- **Three panes**, as in Stainless's Studio ([quickstart Studio](https://www.stainless.com/docs/quickstart-studio/)):
  - **Editor** for the config and the spec, with the language server's diagnostics, completion and
    go-to-definition ([F44](f44-language-server.md)).
  - **SDK preview**: the resource and method tree, each method's signature and usage snippet per
    language, and its types, recomputed from the current edit.
  - **Builds and diagnostics**: each diagnostic with its code, location and fix guidance; clicking it
    jumps to the location ([F4](f04-diagnostics.md)).
- **Saving.** No autosave. Before saving, a diff of the config and spec edits is shown
  ([config diffs](https://www.stainless.com/changelog/config-diffs-in-the-sdk-studio)); saving can be
  followed by a build.
- **Builds.** A local build of every enabled target, with its logs, its SDK diff against the last build,
  detected breaking changes ([F41](f41-breaking-change-detection.md)), and a download of each output.
- **Branches** ([branches](https://www.stainless.com/docs/sdks/test/branches/)): create, switch, delete,
  rebase on or reset to `main`; status shows up to date, unsaved, or builds ahead; "merge to main"
  squash-merges with a Conventional Commit message; a branch can be shared by URL on the same Studio
  instance. Rebase conflicts are resolved in the editor or in git. Branches are ordinary git branches
  of the config ([F40](f40-preview-builds-and-ci.md)).
- **Storage** ([D14](../06-decisions/decision-log.md)).
  - **Postgres** holds the Studio's state: drafts, config branches, build history, users and
    permissions. Only Postgres is supported, and local single-user use runs it from a provided container.
  - **Git stays the source of truth for config and spec.** The Studio re-imports whenever the tracked
    branch moves, and exports its edits as a commit or pull request.
  - **No silent overwrites.** A Studio draft and a git change to the same config raise a conflict for a
    human to resolve.
  - Deleting the database loses drafts and history, never committed config.
- **Access.** By default the Studio binds to localhost for a single user. A team deployment points it at a shared
  Postgres ([D14](../06-decisions/decision-log.md)); bind address, authentication and concurrent-edit handling are specified in the
  phase 3 plan.

**Hosted Stainless pieces and their replacement** ([P8](../01-principles/principles.md))

| Stainless piece | Stainlex replacement |
|---|---|
| Hosted Studio at `app.stainless.com` | `stainlex studio`, self-hosted |
| Config repo managed by Stainless | The user's own repo |
| Branch tarballs on `pkg.stainless.com` | Download from the build panel, or CI artefacts ([F40](f40-preview-builds-and-ci.md)) |
| LLM-drafted first config | `stainlex init` bootstrap ([F9](f09-config-bootstrap.md)); LLM drafting is [D13](../06-decisions/decision-log.md) |
| AI commit messages in the merge dialog | Deterministic messages from the SDK model diff ([F38](f38-versioning-and-release.md)); LLM messages are [D13](../06-decisions/decision-log.md) |
| Generator pinning in Settings (Enterprise) | Editions and the generator version in the repo ([F3](f03-editions.md)) |

**Stainless behaviour honoured**
- Panes, no-autosave, config diffs, diagnostics with fixes, builds and branches, from the sources above.
- References: [platform workflow](../03-stainless-reference/platform-workflow.md),
  [architecture v2](../07-implementation/architecture-v2.md).

**Out of scope**
- Organisation management, SSO, SCIM and audit logs (Stainless Enterprise features tied to its hosted
  service).
- Publishing from the Studio; releases run in CI ([F39](f39-publishing.md)).

**Evidence**
- https://www.stainless.com/docs/quickstart-studio/, retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/test/branches/, retrieved 2026-10-28.
- https://www.stainless.com/changelog/config-diffs-in-the-sdk-studio, retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/test/ai-commit-messages/, retrieved 2026-10-28.
- Notes: [raw 06 §17](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 03 §1](../99-method/raw/03-platform-and-workflow.md).

**Acceptance**
1. With networking disabled, `stainlex studio` opens on localhost, loads an unchanged `stainless.yml` and
   shows the same diagnostics as `stainlex lint`.
2. Renaming a method in the editor updates the SDK preview pane without saving.
3. Saving shows a diff first; cancelling leaves the file unchanged.
4. A build started from the Studio produces the same output as `stainlex build` on the same inputs.
5. Creating branch `feature-x`, editing, and merging to `main` produces one squash commit with a
   Conventional Commit message.

---

**Depends on:** [F4](f04-diagnostics.md), [F37](f37-custom-code-preservation.md),
[F40](f40-preview-builds-and-ci.md), [F41](f41-breaking-change-detection.md), [F42](f42-stainlex-cli.md),
[F44](f44-language-server.md)
**Applies:** [P3, P6, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
