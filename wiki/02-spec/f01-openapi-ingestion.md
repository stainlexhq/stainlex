---
id: F1
title: OpenAPI ingestion
status: built
area: core
phase: 1
depends_on: []
stainless_keys: []
---

# F1 — OpenAPI ingestion

**Area: core · Phase 1 · Stainless parity: full, plus built-in Swagger 2 upgrade and spec combining**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is the first stage of every run. It loads the OpenAPI document, upgrades Swagger 2,
combines several spec files into one, and resolves every `$ref`. The result is a single in-memory document
in which every node remembers where it came from. Every later stage reads that document:
[transforms (F5)](f05-openapi-transforms.md), [normalisation (F7)](f07-models-and-naming.md) and the SDK model
builder ([F6](f06-resources-and-methods.md)).

F1 owns no `stainless.yml` key. The config can only *point at* the spec, and that pointer lives in the
workspace file ([F2](f02-config-file.md)).

**Must do**
- **Accept OpenAPI 3.0.x and 3.1.x**, in JSON or YAML, read by content rather than by file extension.
  - A 3.1 `type: [T, "null"]` is the same nullable as a 3.0 `nullable: true`. Both feed the
    nullable-versus-omitted model in [F19](f19-serialisation-and-presence.md).
  - The 3.1 top-level `webhooks` section is read and handed to [F17](f17-webhooks.md).
- **Upgrade Swagger 2.0 in-process.**
  - Convert it to OpenAPI 3.0 before any other stage runs, and emit a Note that names the upgrade.
  - The upgrade is deterministic: the same Swagger input always gives the same 3.0 output (P3).
  - Swagger 1.x and any other format is a Fatal error.
  - Status: Swagger 2 shared bodies are hoisted to `components.requestBodies`; the SDK model refuses them until model plan task 23.
- **Combine multiple spec files** that the user names (two or more root documents) into one document,
  before transforms run.
  - Paths are merged.
  - Component maps are merged. A component that is byte-identical after `$ref` normalisation in two
    files appears once.
  - The same `method + path` in two files is a Fatal error that names both files.
  - The same component name with different content in two files is an Error that names both locations.
    The run never keeps one copy silently (P6).
- **Resolve `$ref`s.**
  - Internal refs (`#/components/...`) and relative file refs (`./schemas/card.yaml#/Card`) resolve from
    the local disk, relative to the referring file.
  - A spec is untrusted input: it arrives in pull requests. A local file ref is therefore followed only
    inside the repository that holds the root spec (its nearest ancestor with a `.git`), or inside the
    root spec's own directory when no repository holds it
    ([D51](../06-decisions/decision-log-phase-1.md)). Containment is judged on the real path, so an
    absolute path, a `../` past the boundary and a symbolic link leading out are all refused. Each
    raises `Schema/ExternalReference` (Error) at the `$ref`, and the file is never read. A `../shared`
    ref inside the repository keeps working.
  - Remote `http(s)` refs are never fetched implicitly (P8). They raise `Schema/ExternalReference`
    (Error) at the `$ref` unless the user passes `--allow-remote-refs`, which
    [F42](f42-stainlex-cli.md) defines (D35). With it, the document is fetched over HTTPS only, once
    per run, and a fetch or parse failure is the same Error naming the URL and the reason. A
    relative ref inside a remote document resolves against that document's URL, never the local
    disk, and the remote document's bytes count in the spec hash.
  - Cycles are kept as graph edges, not expanded. [F7](f07-models-and-naming.md) then decides whether a
    recursive schema must be a model.
- **Keep a source location on every node:** file, line, column and JSON pointer. That location must
  survive the upgrade, combining and ref resolution. [F4](f04-diagnostics.md) needs it so that every
  diagnostic points at the user's own file, not at a merged intermediate.
- **Preserve source order** of paths, operations, properties and enum members. YAML anchors and aliases
  are expanded. A duplicate mapping key is an Error, never last-one-wins.
- **Fail fast on unusable input** with Stainless's codes: an unparsable document is
  `OpenAPISpecFatalError` (Fatal), structurally invalid OpenAPI is `OAS/NotValid` (Error; a missing `info.version` alone is a Warning,
  [D28](../06-decisions/decision-log-phase-1.md), because Stainless built such specs), a dangling ref
  is `OAS/ReferenceNotFound` (Error; a Warning when nothing generated reads the `$ref`,
  [D240](../06-decisions/decision-log-phase-3-v2.md)), and `NoHTTPMethodFound` (Fatal) means no endpoints are configured. The SDK model raises it
  (model plan task 18), and a spec with no operations is not by itself Fatal here.
- **Report constructs Stainless does not support** instead of guessing:
  - `additionalProperties: {}` raises `Unsupported/EmptyAdditionalProperties` (Warning; write `true` instead).
  - `propertyNames` raises `Unsupported/PropertyNames` (Warning).

  Both are stainlex-only codes ([D25](../06-decisions/decision-log-phase-1.md)), listed in the
  [diagnostics catalogue](f04-diagnostics.md). Each warning points at the node in the file it was written in.
- **Hash the input.** Compute the spec hash that [F34](f34-readme-and-repo-scaffolding.md) writes to
  `.stats.yml` as `openapi_spec_hash`.
  - The hash is taken over the raw input bytes, before any transforms.
  - The hash is MD5 over the raw input bytes, in 32 hex characters ([D24](../06-decisions/decision-log-phase-1.md)).
    Stainlex need not reproduce Stainless's value byte-for-byte: parity is measured on the public surface
    ([D15](../06-decisions/decision-log.md)).

**Stainless behaviour honoured**
- Stainless supports OpenAPI 3.0 and later. Swagger 2 had to be upgraded first, either with an external
  tool or with the GitHub Action's `prepare/swagger` subaction (S11; [raw 03 §2](../99-method/raw/03-platform-and-workflow.md)).
- For multiple specs, Stainless recommended combining them with the Redocly CLI before upload, or running
  one project per spec. It has no config key for multiple specs (S13). The Action's `prepare/combine`
  subaction did the combining in CI.
- An external `$ref` that cannot be resolved is `Schema/ExternalReference`, an Error (S9).
- Reference pages: [platform workflow](../03-stainless-reference/platform-workflow.md),
  [diagnostics catalogue](../03-stainless-reference/diagnostics-catalogue.md).

**Beyond Stainless**
- The Swagger 2 upgrade and spec combining are built into the pipeline rather than run as CI steps.
  `stainlex build` therefore works offline on the same inputs a Stainless customer passed to the Action
  (P8).
- A combine conflict is a coded diagnostic. Redocly's join behaviour is not reproduced.

**Out of scope**
- AsyncAPI, GraphQL, Protobuf and other non-OpenAPI inputs.
- Linting style rules that have no effect on generation.
- Editing the spec. That is [F5](f05-openapi-transforms.md).

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S11: https://www.stainless.com/docs/openapi/requirements/, retrieved 2026-10-28.
- S13: https://www.stainless.com/docs/openapi/multiple/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- `prepare/swagger` and `prepare/combine`: https://github.com/stainless-api/upload-openapi-spec-action,
  retrieved 2026-10-28 ([raw 03 §2](../99-method/raw/03-platform-and-workflow.md)).

**Acceptance**
1. A Swagger 2.0 petstore builds. Its SDK model equals the SDK model built from the same API hand-written as
   OpenAPI 3.0, and the run reports exactly one upgrade Note.
2. A spec split across `root.yaml` and `schemas/*.yaml` with relative refs builds offline, and a
   diagnostic on a property in `schemas/card.yaml` reports that file and line.
3. Two root specs that both define `get /accounts` fail with one Fatal diagnostic naming both files.
4. A ref to `https://example.com/x.yaml` without the opt-in produces `Schema/ExternalReference` and makes
   no network request.
5. Ingesting the same inputs twice gives the same document hash and the same node order.

---

**Status** (`built`). Every acceptance criterion has a passing test named `f1-acceptance-N`, except
that criterion 4 is covered at the loader (the fetcher is called zero times). Its CLI half, that
the CLI itself makes no request without the flag, landed with `--allow-remote-refs` in model plan
task 21: `cli-program.acceptance.spec.ts` checks that a remote `$ref` is refused without the flag and
fetched with it. The spec is read as far as the typed subset: unsupported-construct
warnings cover schemas in `paths` and `components` (schemas, parameters, request bodies, responses) and
run after normalisation today, moving after the transforms with F5. Schemas under `webhooks` are not in the
typed subset yet, so they are not checked until F17 reads them.

**Depends on:** none · **Feeds:** [F5](f05-openapi-transforms.md), [F6](f06-resources-and-methods.md),
[F7](f07-models-and-naming.md), [F17](f17-webhooks.md)
**Applies:** [P3, P6, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
