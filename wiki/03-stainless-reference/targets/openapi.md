---
title: OpenAPI target (Stainless reference)
sources:
  - https://www.stainless.com/docs/openapi/generate-repo/
  - https://www.stainless.com/docs/docs-integrations/
  - https://www.stainless.com/docs/reference/config/
retrieved: 2026-10-28
---

# OpenAPI target — `targets.openapi`

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on; this page records the Stainless **OpenAPI target**. That target
published the customer's spec, plus decorated variants of it, to a Git repository of its own. The owning
stainlex feature is [F32](../../02-spec/f32-openapi-target.md).

**Sources** (all retrieved 2026-10-28):

| Key | URL |
|---|---|
| [OR] | https://www.stainless.com/docs/openapi/generate-repo/ |
| [DI] | https://www.stainless.com/docs/docs-integrations/ |
| [R] | https://www.stainless.com/docs/reference/config/ (sections `targets.openapi` and `openapi`) |

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

---

## Maturity

- No maturity label appears on the target's page [OR].
- It has a dated edition line and is listed alongside the SDK targets in [R].
- Status recorded here: **available, label not stated**. Whether it was GA is **UNCONFIRMED**.

## Why it exists

Stainless gives four uses for the repo [OR]:
- a stable public URL that docs sites can point at;
- a Git history of API changes, whose commit messages are the
  [AI-generated commit messages](../platform-workflow.md) when those are enabled;
- a place to accept issues and pull requests against the spec;
- a way to publish the transformed and code-sample variants next to the base spec.

## What is generated

**Repos**
- Every Stainless build pushes the specs to a staging repo, `stainless-sdks/<project>-openapi`, and to
  the linked production repo [OR].
- No publishing setup is needed beyond linking `production_repo` [OR].

**Default files.** Which files appear depends on the rest of the config [OR]:

| File | When it appears | Contents |
|---|---|---|
| `openapi.json` or `openapi.yml` | always | The base input spec |
| `openapi.with-transforms.yml` | when `openapi.transforms` is set | The spec after the [transforms](../config-reference-readme-openapi-settings.md) have run |
| `openapi.with-code-samples.yml` | when `openapi.code_samples` is set | The spec with SDK snippets under `x-codeSamples` (or the provider-specific field) |

**Custom file set**
- `targets.openapi.options.files` replaces the defaults with an explicit map [OR][R]:
  - each key is an output filename;
  - its `with` list chooses which features are applied: `code-samples`, `transforms`, both, or neither.
- For example, one file can carry the base spec while a second carries both transforms and samples.

**Relation to the "documented spec"** [DI]
- The spec decorated with code samples is also exposed in two other ways:
  - as an output of the GitHub Action, `documented_spec_path`;
  - at a Stainless-hosted "published documented spec URL" that Studio switches on.
- The OpenAPI target is the third, repository-based route.
- The provider-to-extension mapping (`x-codeSamples`, `x-readme.samples-languages`, `x-stainless-snippets`)
  is set by `openapi.code_samples`. It is documented in [docs platform](../docs-platform.md) and the
  [config reference](../config-reference-readme-openapi-settings.md).

## Editions

| Edition | Change |
|---|---|
| `openapi.2025-10-08` | The initial OpenAPI-target edition, and the default when `edition` is absent [OR][R] |

See [editions](../editions.md).

## Config keys

All keys are from [R]. The shared target keys (`readme_title`, `production_repo`, `screencast`, `skip`,
`keep_files`) are in [config reference — targets](../config-reference-targets.md). This target documents no
`publish` block.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.openapi.edition` | string | oldest (`openapi.2025-10-08`) | Target edition |
| `targets.openapi.production_repo` | string \| null | — | Repo the spec files are pushed to on every build. `#branch` is optional; the default branch is `main` |
| `targets.openapi.options.files` | map of filename → object | the default set above | An explicit list of output files |
| `targets.openapi.options.files.*.with` | array of `code-samples` \| `transforms` (required) | — | The features applied to that file. An empty array gives the base spec |

The spec-level keys that feed this target (`openapi.transforms`, `openapi.code_samples`,
`openapi.code_sample_languages`) are documented in
[config reference — readme, openapi and settings](../config-reference-readme-openapi-settings.md).

## Registry and secrets

- No package registry is involved. Publishing means a push to the production repo on every build; there
  is no release PR or tag step [OR].
- Whether release-please runs on this repo is **UNCONFIRMED**.
- General repo mechanics are in [repo and release](../repo-and-release.md).

## Stainlex owner

- Feature: [F32 — OpenAPI target (decorated spec)](../../02-spec/f32-openapi-target.md).
- The decorated content comes from [F5 — transforms](../../02-spec/f05-openapi-transforms.md) and
  [F36 — code samples](../../02-spec/f36-code-samples.md).
- Stainlex writes the files from the user's own CI. The hosted "documented spec URL" has no stainlex
  equivalent ([P8](../../01-principles/principles.md)).

## Open items

- Whether the base file is named `.json` or `.yml`. [OR] says it follows the input format; the exact rule
  is **UNCONFIRMED**.
- The maturity label (**UNCONFIRMED**).
- Whether `targets.openapi` accepts the shared `publish.github` / `publish.release` blocks. [R] lists none
  (**UNCONFIRMED**).
