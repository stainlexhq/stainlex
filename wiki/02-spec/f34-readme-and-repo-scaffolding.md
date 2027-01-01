---
id: F34
title: README, api.md and repo scaffolding
status: built
area: artefact
phase: 1
depends_on: [F6, F10, F20, F21]
stainless_keys: [client_settings.default_client_example_name, readme, readme.example_requests, readme.example_requests.default, readme.example_requests.headline, readme.example_requests.pagination, readme.example_requests.errors, readme.example_requests.retries, readme.example_requests.nested_params, readme.example_requests.http_agent, readme.example_requests.raw_response, readme.example_requests.timeouts, readme.example_requests.default_headers, readme.example_requests.streaming, readme.example_requests.file_uploads, "readme.example_requests.*.type", "readme.example_requests.*.endpoint", "readme.example_requests.*.params", "readme.example_requests.*.response_property", "readme.example_requests.*.assign_to", readme.example_types, readme.include_stainless_attribution, "targets.*.readme_title", "targets.*.screencast", settings.license, settings.license.name, settings.license.contents, settings.license.extension, settings.file_header, organization.contact, organization.docs, organization.security_contact, organization.security_policy_url, organization.security_policy_terms, "resources.*.methods.*.docs.response_property", codeflow.code_owners, readme.example_requests.errors.example_properties, readme.example_requests.file_uploads.file_param, readme.example_requests.file_uploads.file_path, readme.example_types.object, readme.example_types.nullable, readme.example_types.enum, readme.example_types.union, readme.example_types.intersection, "readme.example_types.*.type", "readme.example_types.*.model", "readme.example_types.*.property", "readme.example_types.*.option", "resources.*.document", "resources.*.methods.*.document"]
open_in_later_phase:
  - criterion: `readme.example_types`: no source for the rendering, the key stays `Config/NotYetHonoured`
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
---

# F34 — README, `api.md` and repo scaffolding

**Area: artefact · Phase 1 · Stainless parity: full · Removing attribution free in stainlex (P10)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature writes everything in an SDK repository that is not SDK code: the README with
runnable examples, `api.md`, the contributor and security documents, the licence, the developer scripts,
the CI workflows, and `.stats.yml`. Every file is generated deterministically and lands on the
`generated` branch ([F37](f37-custom-code-preservation.md)).

**Must do**
- **README.**
  - Title from `targets.<lang>.readme_title` (rendered as "<Title> API Library"); an optional video from
    `targets.<lang>.screencast` (mp4, webm or mov under 10 MB)
    ([config reference](https://www.stainless.com/docs/reference/config/)).
  - Sections for installation, usage, every runtime feature the SDK has (errors, retries, timeouts,
    pagination, streaming, uploads, raw responses, logging, undocumented requests), requirements and
    versioning.
  - Every code example is rendered from `readme.example_requests`
    ([README docs](https://www.stainless.com/docs/sdks/configure/readme/)). Each entry is `{type: request,
    endpoint, params, response_property, assign_to}`; `file_uploads` also takes `file_param` and
    `file_path`; `errors` also takes `example_properties`. The slots are `default` (inherited by the
    others), `headline`, `pagination` (required when pagination is configured), `errors`, `retries`,
    `nested_params`, `http_agent`, `raw_response`, `timeouts`, `default_headers`, `streaming` and
    `file_uploads`. The Python-only `raw_streaming_response` is owned by [F22](f22-python.md).
  - Per-language overrides under `readme.<lang>` are accepted; their exact shape is **UNCONFIRMED**.
  - `readme.example_types` names models used to show building and reading types.
  - The client variable name in examples is `client_settings.default_client_example_name` (default
    `client`).
  - `readme.include_stainless_attribution` controls the attribution line. Stainless required a paid plan
    to turn it off; that is free in stainlex ([P10](../01-principles/principles.md)). Its default is
    `true`, as the config reference cites (M2-Q31, amended 2026-11-07, M2c task 128; it was
    **UNCONFIRMED**). A migrated config keeps whatever the SDK's README already shows; stainlex never adds
    a Stainless or stainlex attribution line to a migrated SDK unless the config asks for one.
  - *Amended 2026-11-07 (M2c task 128).* The SDK model reads every slot above into
    `ISdkModel.readmeExamples`, `default` first. A slot is its own keys over `default`'s, key by key, and
    `params` is replaced whole rather than merged (**UNCONFIRMED**: the config reference says only that a
    slot inherits `default`). A slot left with no endpoint is `ReadmeExample/EndpointNotConfigured`. The
    settings (`readme_title`, `screencast`, the client variable, attribution, `example_types`) are in
    `ISdkModel.readme`, for the TypeScript target only (`targets.typescript.readme_title` and
    `screencast`; M18 task 1328 adds `targets.python.readme_title` and `targets.go.readme_title` as `pythonTitle` and
    `goTitle`, the Python one from H `README.md:1,6@9be4f056`, the Go one UNCONFIRMED). The example's own `name` holds the slot; there is no separate `slot` field. These keys
    are carried, and each is honoured as the README writer renders it: task 132 (2026-11-07) renders `readme_title`,
    `screencast`, the client variable, attribution, and the `default`, `headline`, `errors`, `retries`,
    `timeouts`, `pagination`, `raw_response`, `default_headers`, `nested_params` and `http_agent` slots (a slot's
    `assign_to` and `response_property` only where its section assigns or logs the result), and
    `errors.example_properties`. The README's browser-support wording and its attribution line are stainlex's own, **UNCONFIRMED** against Stainless (D38). Dated note (2026-12-17): the maintainer set the attribution line to `This SDK was generated with [stainlex](https://stainlex.dev), the open-source Stainless alternative.` in every target's README; it replaces `This SDK was generated with stainlex, an open-source SDK generator.`, and `include_stainless_attribution: false` still omits it. A `pagination` slot on an SDK with no paginated method is `Config/KeyNotApplicable`, and one naming a method that is not paginated is `ReadmeExample/MethodNotPaginated` (task 132 fix round 1). A request example drops a read-only field of a model used on both sides, reporting `ReadmeExample/UnknownProperty` (a caller does not send it; Task 110 makes the request type omit it). Task 133a (2026-11-08) renders `streaming` and `file_uploads`. The streaming section iterates the
    slot's call with `for await`, and passes `stream: true` to a dual-mode method, read from its
    streaming model (OD-61 point 7). The file-uploads section writes the file into the parameter
    `file_param` names, read from disk at `file_path` (default `my/file.txt` [S]) and made from bytes
    by `toFile`. A `file_uploads` slot with no `file_param` is `ReadmeExample/MissingParam`
    at the slot, a `file_path` beside it included (OD-70). A `file_param` that is no parameter of the
    method is `ReadmeExample/UnknownProperty`, and one whose type is not itself a file is
    `ReadmeExample/InvalidParameter`: only a top-level file parameter is supported, not a file nested
    in an object or list. All three are Notes, and the README writes no file. A spread body's variant
    fields count as parameters. A `streaming` slot is checked as `pagination` is: `Config/KeyNotApplicable` on an SDK with
    no streaming method, `ReadmeExample/MethodNotStreaming` when it names a method that does not
    stream. A streaming method counts only when a generated target writes it as a stream: one whose
    `skip` lists `node` does not, for the section, the slot check and the Warning below (OD-70).
    An SDK with paginated or streaming methods whose config leaves the slot key out gets
    `Readme/MissingPaginationSnippet` or `Readme/MissingStreamingSnippet` (Warning; only when the key
    is absent, OD-61 point 5). The stainlex-only `Readme/MissingPaginationExample` is retired.
    `streaming.assign_to` is not read and stays `Config/NotYetHonoured`, and so does `example_types`
    until task 133a2. **UNCONFIRMED:** whether `readme_title` holds "Acme" or the full
    "Acme API Library" (carried as written), and the default `file_path` (`my/file.txt`, a schema-capture
    value; the model carries `null` and the writer chooses). `readme.example_types.*.type` is
    shape-derived: the config reference gives the value form `{type: model, ...}` (lines 72-76) but no
    row for the key.
  - Every example is type-checked against the generated SDK during the build; a failing example is a
    diagnostic, never a broken README ([P6](../01-principles/principles.md)).
    *Built 2026-11-08 (M2c task 133b, OD-61).* After a passing lint step, each TypeScript block of
    the shipped README becomes a unit `readme/<n>.ts` in the check-only directory (never in the SDK),
    behind a preamble: the package import when the block has none, and `declare const client` when
    the block does not create the client. One tsc run over every unit, under a check-only
    `tsconfig.readme.json` that extends the check tsconfig and sets `module: es2022` for top-level
    `await`. Each failing block is one `ReadmeExample/TypeCheckFailed` (Error) naming the block, its
    heading and the `README.md` line of each error. Like `TestCommandError`, the build reports
    failing; unlike it, the SDK and its README are still written.
- **`api.md`.** Grouped by resource and sub-resource. Each group lists its types, then its methods; each
  method line shows the HTTP verb and path and links to its source file
  ([openai-python api.md](https://raw.githubusercontent.com/openai/openai-python/main/api.md)).
  `resources.*.methods.*.docs.response_property` documents a method as returning one property of its
  response. The `document: false` flags on resources and methods (owned by
  [F6](f06-resources-and-methods.md)) remove entries. A method's `document: false` is already carried
  on the SDK model as `IMethodModel.isDocumented` (M1a task 18), and the snippet and `api.md` writer must
  honour it.
- **Organisation documents.** `CONTRIBUTING.md`; `SECURITY.md` from `organization.security_contact`
  (defaults to `organization.contact`), `security_policy_url` and `security_policy_terms`; documentation
  links from `organization.docs`.
- **Licence.** `settings.license` is `Apache-2.0` (default), `MIT`, or a custom `{name, contents,
  extension}`, written to `LICENSE`. `settings.file_header` is a comment placed at the top of every
  generated source file.
- **Developer scripts.** `scripts/bootstrap`, `scripts/format`, `scripts/lint`, `scripts/build`,
  `scripts/test` and `scripts/mock` ([F35](f35-tests-and-mock-server.md)), each working on a fresh clone
  with only the language toolchain installed. Optional `.devcontainer/` and `Brewfile`.
- **CI workflows.** `.github/workflows/ci.yml` (lint, build, test), plus the publish, release-doctor and
  breaking-change workflows whose content is owned by [F39](f39-publishing.md) and
  [F41](f41-breaking-change-detection.md). CI never references the `stainless-sdks` staging org,
  `pkg.stainless.com` or `STAINLESS_API_KEY` ([P8](../01-principles/principles.md)).
- **CODEOWNERS.** `codeflow.code_owners` (a map of path to owners) is rendered into `CODEOWNERS`.
- **`.stats.yml`.** Records `configured_endpoints`, `openapi_spec_url`, `openapi_spec_hash` and
  `config_hash`. The hashes are MD5 hex digests of the input files' raw bytes, taken before transforms
  ([D24](../06-decisions/decision-log-phase-1.md)), so they are stable across machines
  ([P3](../01-principles/principles.md)). Several customer repos now carry only `configured_endpoints`;
  whether Stainless itself shrank the file is **UNCONFIRMED**. `openapi_spec_url` is written only when the
  config names a spec URL the user controls.
- **Files never touched.** `examples/`, `src/lib`-style custom directories, and anything listed in
  `keep_files` ([F37](f37-custom-code-preservation.md)). Release-please files are owned by
  [F38](f38-versioning-and-release.md); `MIGRATION.md` for the TypeScript move from `node` by
  [F21](f21-typescript.md).

**Stainless behaviour honoured**
- Every key in the front-matter, as above. References:
  [config reference](../03-stainless-reference/config-reference.md),
  [repo and release](../03-stainless-reference/repo-and-release.md),
  [pricing and tiers](../03-stainless-reference/pricing-and-tiers.md),
  [key mapping — config](../04-migration/key-mapping-config.md).
- Repository layout observed in lithic-node at v0.143.0: `.devcontainer/`, `Brewfile`, `CHANGELOG.md`,
  `CONTRIBUTING.md`, `LICENSE`, `SECURITY.md`, `README.md`, `api.md`, `.stats.yml`, release-please files,
  `bin/`, `scripts/`, `examples/`, `tests/` ([lithic-node](https://github.com/lithic-com/lithic-node)).
- Generated commits that change only metadata are titled "codegen metadata", and CI lint and build skip
  them (lithic-node).
- `readme.example_types.{object, nullable, enum, union, intersection}` each name a `model` (a dotted
  path) and a `property`, or for `enum` an `option`. `readme.example_requests.python.raw_streaming_response`
  is the per-language form of the Python example also described in [F22](f22-python.md).
  Stainlex requires only `organization.name` at the top level ([D21](../06-decisions/decision-log-phase-1.md)); the
  [machine schema](https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json)
  also required `environments`, `resources` and `readme`.

**Out of scope**
- `CHANGELOG.md` content ([F38](f38-versioning-and-release.md)).
- Code samples written into the spec ([F36](f36-code-samples.md)) and the docs site ([F45](f45-docs-site.md)).

**Evidence**
- https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (Stainless's machine config schema, Wayback capture of 2026-05-17), retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/configure/readme/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/configure/custom-code/, retrieved 2026-10-28.
- https://github.com/lithic-com/lithic-node (tag v0.143.0), retrieved 2026-10-28.
- https://raw.githubusercontent.com/openai/openai-python/main/api.md, retrieved 2026-10-28.
- Notes: [raw 06 §14](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 02 §3](../99-method/raw/02-sdk-runtime-and-targets.md).

**Acceptance**
1. Every README code block for every enabled target compiles or type-checks against the generated SDK.
2. Omitting `readme.example_requests.pagination` while pagination is configured raises a diagnostic.
3. `settings.license: MIT` writes the MIT text to `LICENSE`, and `settings.file_header` appears at the top
   of every generated source file and nowhere else.
4. Two builds from the same inputs produce byte-identical scaffolding, including `.stats.yml`.
5. `scripts/bootstrap && scripts/lint && scripts/test` succeed on a fresh clone of each shipped target's repo (TypeScript in phase 1).
6. No generated file contains `stainless-sdks`, `pkg.stainless.com` or `STAINLESS_API_KEY`.

---

**Depends on:** [F6](f06-resources-and-methods.md), [F10](f10-client-and-environments.md),
[F20](f20-target-contract.md), [F21](f21-typescript.md)
**Applies:** [P3, P6, P8, P10](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**M2c status (2026-11-08).** Branch `m2c-typescript`. F34 stays `in-progress`. The README model, the README sections,
the per-block compile check, `api.md`, the licence, the organisation files, `MIGRATION.md`, the developer scripts and CI
are built, and acceptance scenarios 1 to 6 exist and pass. `readme.example_types` is not rendered yet, so the page still
owns an open item (ruling M74). Hashes are lane commits, with the merge hash where the ledger
(`m2c-typescript-plan-v1/progress.md`) gives one; a bare task report is `task-NNN-report.md` under
`.superpowers/sdd/m2c-typescript-plan-tasks-*-v1/`.

**Built, by task**
- **README model and attribution default (task 128).** The config reads every `example_requests` slot, `example_types`,
  `include_stainless_attribution` (default true), `default_client_example_name`, `readme_title` and `screencast`, and the
  SDK model carries them as `ISdkModel.readme` (`5dc85802`, fix `9c956b48`; task-128-report).
- **`api.md` (task 129).** Written by `ApiMdFileService`; `resources.*.document` is honoured (`494803c6`, fix `4b091602`;
  m2c `0ab95756`; task-129-report). A dual-mode method shows its non-stream type, and `document: false` hides the
  resource's sub-resources (ledger, task 129 review).
- **`LICENSE` and `settings.file_header` (task 130).** `LICENSE` follows `settings.license`; the header is stamped on every
  source file the writer produces, and on `jest.config.ts` and `scripts/*` (`21075383`, fix `0ef1a312`; task-130-report).
  Per OD-50 an MIT file names `organization.name` with no year, and no placeholder ever ships.
- **`CONTRIBUTING.md`, `SECURITY.md`, `CODEOWNERS` (task 131).** `OrganisationFilesService`, wired into the target build by
  the fix round (`23b736d3`, `9e703dc5`; m2c `68b22b61`; task-131-report). Task 132 made it render install and script
  commands from `IClientModel.packageManager` (task-132-report).
- **`MIGRATION.md` (task 106), `scripts/bootstrap`, `scripts/format`, `scripts/lint` and `.github/workflows/ci.yml`
  (task 107).** CI has jobs `lint`, `build` and `test`, and names none of `stainless-sdks`, `pkg.stainless.com` or
  `STAINLESS_API_KEY` (`b316d254`; `3314a183`, `4b3606e5`; task-106-report, task-107-report).
- **README sections I (task 132; OD-63, OD-65).** `readme-file.service.ts` assembles the README, with the sections in three
  services: usage, errors, retries, timeouts, pagination, versioning, requirements and attribution; raw responses, default
  headers, nested params, `http_agent`, logging, undocumented requests and browser support; and the shared snippet
  builder. The README writes a slot's own keys over `default`, and keys that cannot render stay `Config/NotYetHonoured`
  (P1). Commit `b8ec24e2`, fix rounds to `3d539dd9`, merged `7c8d7d33`, `a135c8ce`, `c5d97393` (task-132-report; ledger).
  The review's three problems (pagination keys, the compile deferral, copied prose) were ruled in OD-63, and
  `ReadmeReadOnlyService` stays a service of its own (OD-65).
- **Per-block README check (task 133b; OD-61).** Every TypeScript block of the shipped README is type-checked in one tsc
  run, and each failing block is one `ReadmeExample/TypeCheckFailed` (details in the inline note above). Commit
  `e7c03734`, rebased `92f8a1a1`, review round `386d4981` (task-133b-report; task-134-report).
- **README sections II (task 133a; OD-61, OD-70).** The streaming and file-upload sections, `file_param` resolution
  (`ReadmeExample/UnknownProperty`, `InvalidParameter`, `MissingParam`), and the slot rules for `pagination` and
  `streaming` (`Config/KeyNotApplicable`, `MethodNotPaginated`, `MethodNotStreaming`, `Readme/MissingPaginationSnippet`,
  `Readme/MissingStreamingSnippet`). Commit `825d10e4`, rebased `3d4651fb`, `a6ff6a77`, with the minors `79e79ed1`
  (task-133a-report; task-134-report). The fixture shipped by task 134 renders 15 blocks.
- **Acceptance scenarios and the offline clone (task 134; OD-73).** The `readme` fixture and
  `test/e2e/m2-readme-scaffolding.e2e.spec.ts`, commit `a5ff4e76` (task-134-report). Acceptance 5 first failed because
  pnpm 11 stops on the build script of `@scarf/scarf` (pulled in by Prism); the generated SDK now ships a
  `pnpm-workspace.yaml` whose `allowBuilds` declines it, because pnpm 11 no longer reads the `pnpm` field of
  `package.json` (`73e397ca`; OD-73, amended). Merged with the README lane.

**Acceptance status at this note**
| # | Acceptance | Evidence | State |
|---|---|---|---|
| 1 | Every README block compiles | e2e `f34-acceptance-1`: 15 blocks, no `TypeCheckFailed`; a broken variant raises exactly one | Met (task-134-report) |
| 2 | Missing pagination snippet is a diagnostic | `f34-acceptance-2`: `Readme/MissingPaginationSnippet` Warning at `readme.example_requests` | Met (task-134-report; OD-61.5) |
| 3 | MIT text and the file header only on source files | `f34-acceptance-3`; unit and core specs in task 130 | Met (task-134-report) |
| 4 | Two builds are byte-identical, `.stats.yml` included | `f34-acceptance-4`: equal `.stats.yml` bytes and equal `hashTree` | Met (task-134-report) |
| 5 | `scripts/bootstrap && lint && test` on a fresh clone | `f34-acceptance-5`, offline per M2-Q33, after OD-73 | Met locally, with a precondition below |
| 6 | No hosted-Stainless string in any output | `f34-acceptance-6`: `check-no-hosted-stainless.mjs` on the main, broken and clone outputs | Met (task-134-report) |

The offline clone in acceptance 5 depends on a pnpm store that already holds the packages, and part of what this machine's
store holds came from an unplanned fetch during task 134's experiments (ledger, task 134 review). A CI run must seed the
store, and the test should say so in a precondition hint (carried to task 139 and M3). The M2c proof run is recorded in
the [parity gate plan](../07-implementation/phase-1/parity-gate-plan-v1.md) §15, not here.

**UNCONFIRMED** (all stainlex's own wording or reading)
- Slot inheritance and the attribution default (task-128-report). Whether `readme_title` holds "Acme" or "Acme API Library".
- The README's section order, prose, browser-support wording and the default `my/file.txt` (OD-63, OD-70; task-132-report,
  task-133a-report).
- The `api.md` layout choices: where `$client` methods and models-only groups sit, WebSocket methods unlisted, the
  streamed return form (task-129-report).
- That Stainless fills an MIT licence this way (OD-50); that `file_header` is comment content and not user-written comment
  markers; the leading dot added to a custom licence extension (task-130-report).
- The headings and prose of `CONTRIBUTING.md`, `SECURITY.md` and `MIGRATION.md`, and writing no `SECURITY.md` when no
  contact is configured (task-131-report, task-106-report). CI triggers and action versions (task-107-report).
- Declining `@scarf/scarf`'s build script is stainlex's own choice for the generated SDK (OD-73); no Stainless source.

**Re-owned past M2.** OD-60 and OD-62 name no F34 kind. Task 104 deleted the `noPackageName` kind and its F34 owner entry
(F21 note above). Not in M2c: `enable_treeshaking` (M2-Q28) (task-140-brief); built in M5c task 507 (2026-11-12): with the option on, the README gets a `### Tree shaking` section first under Advanced usage ([F21 status note](f21-typescript-status.md)).

**Open, with owners**
- `readme.example_types` and its dotted-path resolver (OD-61, the part called 133a2) still raise `Config/NotYetHonoured`
  (OD-61.6). The ledger has no 133a2 entry, so it is not built; no owner is recorded.
- `streaming.assign_to` stays `Config/NotYetHonoured` (task-133a-report).
- `docs.response_property` stays `Config/NotYetHonoured`: task 129 needs an `IMethodModel` field and a ruling on a missing
  property (task-129-report). No owner is recorded in the report or the ledger.
- `ci.yml` and the new scripts carry no executable bit, so CI runs them through `bash` (task-107-report).
- `@stoplight/prism-cli` declares `node >=24.18.0`, which makes a Yarn 1 install fail on an older Node; the default Yarn
  edition cannot bootstrap there, and no owner is recorded (task-134-report, gap 2).

**M3 status (2026-11-10, task 233).** Two of the three open keys above are closed; the third is re-owned.
- `docs.response_property` is honoured. A method's `docs.response_property` is read into `IMethodModel.docsResponseProperty`
  (a name, `false` for the whole response, `null` when unset; `true` is read as unset). Before any build, a name that is not
  on the method's response (its `responseType`, composed models included; a union, `unknown` or open object accepts any name)
  raises the catalogued `ReadmeExample/UnknownResponseProperty` (Note) at the key. A README slot's own `response_property` is
  checked the same way at its slot key, and a bad name is dropped, so the example logs the whole response and the README still
  type-checks instead of failing late as `ReadmeExample/TypeCheckFailed`. A slot with no `response_property` of its own falls
  back to the method's valid `docs.response_property`. **UNCONFIRMED:** which snippets Stainless applies the method's value to
  (README usage, code samples (F36) or `api.md`); the fallback is the smallest defensible effect, and stainlex's own.
- `readme.example_requests.streaming.assign_to` is honoured as the name of the stream variable (`const <name> = await …`,
  `for await (const event of <name>)`); the default stays `stream`. **UNCONFIRMED:** whether Stainless applies it to the stream
  or to each event. The reference says only that it is the variable the result is assigned to
  (`config-reference-readme-openapi-settings.md`), so a wrong guess costs one variable name. As with every slot, the `streaming`
  slot inherits `default`'s `assign_to` when it sets none.
- `readme.example_types` stays `Config/NotYetHonoured` and is **re-owned to phase 2** (D86): no source shows the rendered types
  section or what an unresolved `model` path should raise, so building it would invent README prose.

*Added 2026-11-10 (task 233, fix round 1).*
- A `response_property` a slot inherits from `default` is reported once, at `default`'s key, where it was written; a slot's own
  is reported at the slot's key.
- Only methods under `resources` are validated: WebSocket and webhook-unwrap methods are not.
- `assign_to` is not checked as an identifier. No catalogued diagnostic fits an invalid variable name (`ReadmeExample/InvalidParameter`
  is about an example's param values), and a new code is not invented, so a name such as `my-stream` is kept as written and
  fails late as `ReadmeExample/TypeCheckFailed`. **UNCONFIRMED** whether Stainless validates it; the same holds for the
  `pagination` and `errors` slots' `assign_to`.

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 6 pass (`f34-acceptance-1` to `-6`, task 134). `docs.response_property` and `streaming.assign_to` are honoured (task 233); `readme.example_types` is re-owned to phase 2 (D86, above). Acceptance 5 meets its offline precondition in CI through the pnpm store seed (commit `4f9955e7`); its first green run on CI is recorded with the M3 proof (task 241).

**2026-11-10 (M4 task 308, D103): carry-over evidence verdicts.** Sources: recon R4 and R5 (pinned SHAs, retrieved 2026-11-10) and the [M4 design](../07-implementation/phase-2/m4-design-v1.md) §3.4 and §5. A file counts only under the provenance rule (design §3.4, D103 item 2: Stainless banner on a release before the generator switch; a bannerless runtime file only when identical across two independent same-vintage SDKs). "Phase 3" below means owner "phase 3, re-check on new evidence" (D103 item 4); the diagnostic or refusal stays. No status change.

- `readme.example_types`: NO SOURCE for the rendering (R5 §6). No README shows a section built from a configured model (OA-GO, CF-GO and LI-GO use canned placeholder names). The key stays `Config/NotYetHonoured`. Owner: phase 3.

**Note, 2026-12-05 (M7 task 636, parity round 1).** A `pagination` slot on an SDK with no paginated method is a
`Config/KeyNotApplicable` Warning now, not an Error, and the README leaves the section out, as OneBusAway's README does
under such a config ([F4](f04-diagnostics.md), dated note).

**Note, 2026-12-23 (M18 task 1349): the Python target writes `CONTRIBUTING.md`, `SECURITY.md` and `CODEOWNERS`, and the README ends with Contributing.** The Python profile lists `ArtefactKind.organisationFiles`, so the config-driven `OrganisationFilesService` writes `SECURITY.md` and `CODEOWNERS`, and its `renderContributingGuide` writes `CONTRIBUTING.md` fresh from the scripts the writer generates and the package manager (uv or Rye). Sections follow A (`CONTRIBUTING.md:5-137@40155da`) and GP (`CONTRIBUTING.md:1-113@a64efa1`), both pinned now: setting up the environment, modifying/adding code, using the repository from source, running tests, linting and formatting. UNCONFIRMED: the title line (neither guide has one) and `src/<package>/lib/` as the custom-code directory. Left out because the writer writes nothing for them: the examples, snapshot and publishing sections. The README Contributing section sits after Requirements (`I README.md:446-448@12b6674`, `L README.md:525-527@a345491`, `GP README.md:472-474@a64efa1`). Tested: `python.language-profile.spec.ts`, `python-organisation-files.spec.ts`, `python-readme.spec.ts`. No status change.

**Note, 2026-12-23 (M18 task 1367, ruling RD-1): a README example never calls a method its target leaves out.** A config `skip` of a method a README example calls stays `ReadmeExample/EndpointNotConfigured` (Error) and the example is left out, as before. Under `build --skip-unsupported`, an example whose method the target left out calls the `default` example's method instead, else the first method the target writes that takes no argument, else the README writes no call; one `ReadmeExample/MethodSkipped` Warning per skipped method names the method, the replacement and the slots ([F4](f04-diagnostics.md)). The move is made once for every target, in core, on the target's own copy of the SDK model (`SkippedReadmeExampleService`). **UNCONFIRMED:** no pinned Stainless SDK, config reference page or doc records what a README shows when its example method is not generated for a language, so the fallback is stainlex's own.

**Note, 2026-12-24 (M18 net effect).** M18 (Python and Go gaps): Python and Go take `readme_title` (task 1328), the Python target writes its repository files (1349) and the Go target its (1340), a README example never calls a method its target leaves out (1367), and repository links come from the one resolved production repository the SDK model carries (1377, R56). See the [M18 proof page](../07-implementation/phase-3/m18-python-go-gaps-proof-v1.md).

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 1 open entry in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.

**Note, 2026-12-26 (R-I).** `ReadmeExample/MissingParam` covers the required fields of the declared models a body composes. A
declared `oneOf` among them asks for the fields of the variant the example comes closest to.

**Note, 2027-01-01 (F46 plan, T4): `readme.example_requests.nested_params.response_property`.** TypeScript's Nested params section
logs that property of the result, and Python's prints it, as the usage section does with `headline`'s (UNCONFIRMED: no source shows
the section's wording). Go's README has no such section in any pinned SDK, so a `nested_params` example raises the Note
`Unsupported/ReadmeBlockOmitted` there. Specs: `readme-section.service.spec.ts`, `python-readme.spec.ts`,
`go-readme-example.service.spec.ts`.
