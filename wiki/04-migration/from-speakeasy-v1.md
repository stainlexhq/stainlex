---
title: Moving from Speakeasy — files, concepts and the stainlex.yml mapping
sources:
  - https://www.speakeasy.com/docs/speakeasy-reference/generation/gen-yaml (retrieved 2026-12-24)
  - https://www.speakeasy.com/docs/speakeasy-reference/generation/ts-config (retrieved 2026-12-24)
  - https://www.speakeasy.com/docs/speakeasy-reference/workflow-file (retrieved 2026-12-24)
  - https://www.speakeasy.com/docs/speakeasy-reference/extensions (retrieved 2026-12-24)
  - https://www.speakeasy.com/docs/sdks/customize/code/custom-code/custom-code (retrieved 2026-12-24)
  - https://www.speakeasy.com/docs/sdks/manage/migrate/workflow-migration (retrieved 2026-12-24)
  - https://www.speakeasy.com/llms.txt (retrieved 2026-12-24)
  - https://buildwithfern.com/lp/leave-speakeasy (retrieved 2026-12-24)
  - https://github.com/mistralai/client-python/tree/b53a00c8156b802392f86d12474ba4d1b4a78f38/.speakeasy (retrieved 2026-12-24; pinned as test/reference/mistral-client-python-speakeasy-b53a00c8)
retrieved: 2026-12-24
---

# Moving from Speakeasy

Speakeasy is a CLI-and-GitHub-Action SDK generator. Unlike Stainless and Fern, it keeps its configuration
**inside each SDK repository**, in a `.speakeasy/` folder, and drives naming and behaviour mostly through
`x-speakeasy-*` extensions and OpenAPI Overlays. Its public site now leads with an "AI control plane" and MCP
gateway (https://www.speakeasy.com/llms.txt, retrieved 2026-12-24), which is a reason its SDK customers may
look around ([P12](../01-principles/principles.md)). This page lists the Speakeasy files, maps each concept
to the `stainless.yml` / `stainlex.yml` vocabulary on the [key mapping](key-mapping.md) pages, and says what
a stainlex importer reports. Under [D166](../06-decisions/decision-log-phase-3-v2.md) the importer writes
`stainlex.yml`. Evidence: Speakeasy's reference docs as cited and the pinned `.speakeasy/` folder of
`mistralai/client-python@b53a00c8`.

---

## 1. The files a Speakeasy user has

The pinned Mistral repo holds `.speakeasy/gen.yaml`, `gen.lock`, `workflow.yaml`, `workflow.lock` and
`python-overlay.yaml`, plus `.genignore`, `RELEASES.md` and `USAGE.md` at the root.

| File | Where | What it holds | Importer action |
|---|---|---|---|
| `.speakeasy/workflow.yaml` | SDK repo (or a central repo) | `workflowVersion`, `speakeasyVersion` (`latest`, `pinned` or a version), `sources.<name>` (`inputs[].location`, `overlays[]`, `transformations[]`, `output`, `registry`), `targets.<name>` (`target`, `source`, `output`, `publish`, `testing`, `codeSamples`) | Main input: one stainlex target per Speakeasy target, one workspace spec per source |
| `.speakeasy/gen.yaml` | SDK repo, per target directory | `configVersion: 2.0.0`; `generation` (all targets); `management` and `features` (Speakeasy-maintained, "do not edit"); one language block (`python:`, `typescript:` …) | Main input for naming and behaviour |
| `.speakeasy/gen.lock` | SDK repo | Generated state: `lockVersion`, `id`, `management` (`docChecksum`, `docVersion`, `speakeasyVersion`, `generationVersion`, `releaseVersion`, `configChecksum`, `repoURL`, `published`), `persistentEdits` (`pristine_commit_hash`, `pristine_tree_hash`), `features`, `trackedFiles`, `examples`, `releaseNotes`, `generatedFiles` (fields from the pinned file) | Read only. `releaseVersion` seeds the current version; `persistentEdits.pristine_commit_hash` is the adoption baseline (§4). Never copied into config |
| `.speakeasy/workflow.lock` | SDK repo | Resolved source digests (`sourceRevisionDigest`, `sourceBlobDigest`) and tags per source | Read only, for the report: proves which spec revision the last build used |
| Overlay files (for example `.speakeasy/python-overlay.yaml`) | SDK repo | OpenAPI Overlay 1.0 actions applied before generation | Transform to `openapi.transforms` (§3) |
| `.speakeasy/patches/**.patch` | SDK repo | Custom-code patch files re-applied after each generation | Adoption, not config (§4) |
| `.genignore` | SDK repo | Files the generator must not touch | `targets.<lang>.keep_files` |
| `.github/workflows/sdk_generation*.yaml`, `sdk_publish*.yaml` | SDK repo | `speakeasy run` via the Speakeasy action | Replaced by the stainlex action ([F40](../02-spec/f40-preview-builds-and-ci.md)); publish workflow names reviewed against trusted publishers ([publishing handover H5](publishing-handover.md)) |
| `SPEAKEASY_API_KEY` secret | SDK repo | Auth for the CLI and registry | Listed for deletion |
| `RELEASES.md`, `USAGE.md`, `README-PYPI.md` | SDK repo | Generated docs | Not inputs; regenerated or kept as custom files by the user's choice |

Older Speakeasy SDKs (before March 2024) lack `workflow.yaml`; Speakeasy's own `speakeasy migrate` creates it
(https://www.speakeasy.com/docs/sdks/manage/migrate/workflow-migration, retrieved 2026-12-24). The stainlex
importer accepts `gen.yaml` alone and asks for the spec path.

---

## 2. Concept map to `stainlex.yml`

### Maps directly

| Speakeasy | stainlex.yml / workspace | Notes |
|---|---|---|
| `workflow.yaml` `targets.*.target: python|typescript|go` | `targets.python|typescript|go` | Other targets raise `Config/NotYetHonoured`; `terraform` maps to `targets.terraform` (phase per [targets map](key-mapping-targets.md)) |
| `sources.*.inputs[0].location` (local path) | workspace `openapi_spec` | |
| `targets.*.output` | workspace `targets.<lang>.output_path` | Mistral writes two extra SDKs to `./packages/azure` and `./packages/gcp` |
| `<lang>.packageName` | `targets.<lang>.package_name` | Mistral: `mistralai` |
| `generation.sdkClassName` | `client_settings.default_client_name` | Mistral: `Mistral` |
| `<lang>.envVarPrefix` | `client_settings.default_env_prefix` | Mistral: `MISTRAL` |
| `generation.repoUrl` | `targets.<lang>.production_repo` | Or `gen.lock` `management.repoURL` |
| `generation.mockServer.disabled` | `settings.disable_mock_tests` | |
| `generation.tests.generateTests: false` | `settings.disable_tests` | |
| `.genignore` lines | `targets.<lang>.keep_files` | Globs expanded or reported |

### Maps with a transform

| Speakeasy | stainlex.yml | Transform |
|---|---|---|
| `x-speakeasy-group` and `x-speakeasy-name-override` on operations | `resources.*.methods.*` | Dotted groups become nested `subresources`; the name override becomes the method key |
| `x-speakeasy-name-override` on schemas / properties | `resources.*.models.*` or `openapi.transforms` rename | Config, not spec |
| `x-speakeasy-pagination` (`type: offsetLimit|cursor|url`, `inputs`, `outputs` with JSONPath) | `pagination[]` + `resources.*.methods.*.paginated` | One scheme per distinct shape. JSONPath outputs deeper than one property are reported (UNCONFIRMED how deep stainlex's `response` paths go) |
| `x-speakeasy-retries` and `generation` retry defaults | `client_settings.default_retries.*` or method `default_request_options.max_retries` | Backoff fields map to `initial_delay_seconds` / `max_delay_seconds` (unit conversion from milliseconds) |
| `x-speakeasy-globals` | `client_settings.opts.*` (`send_in_header` / `send_as_query_param` / `send_as_path_param`) | One option per global parameter |
| `x-speakeasy-ignore` | `unspecified_endpoints[]`, method `skip`, or a transform `remove` | By location |
| `x-speakeasy-deprecation-message` | method `deprecated` + message | |
| `x-speakeasy-enums`, `x-speakeasy-enum-descriptions` | `x-stainless-naming` semantics in config / `x-enum-descriptions` | Names into config; descriptions honoured as documented |
| `x-speakeasy-usage-example` | `readme.example_requests.default` | First flagged operation wins; others reported |
| `x-speakeasy-server-id` | `environments.*` keys | |
| `x-speakeasy-errors` | Error mapping per status (stainlex derives error classes; UNCONFIRMED equivalence) | Reported per operation where output differs |
| `x-speakeasy-mcp` | `resources.*.methods.*.mcp` (`tool_name`, `description`, `tags`) | Field names differ |
| `x-speakeasy-extension-rewrite` | Applied by the importer before mapping | The importer resolves the rewrite map itself, so rewritten vendor extensions are read |
| Overlays (`sources.*.overlays[]`) | `openapi.transforms[]` | §3 |
| `sources.*.transformations[]` (`removeUnused`, `filterOperations`, `cleanup`) | `openapi.transforms` `remove`, `unspecified_endpoints` | `cleanup` (formatting) has no effect on generation; Note |
| `targets.*.publish.pypi` / `.npm` (token) | `targets.<lang>.publish.pypi|npm` (`auth_method`) | Token publishing maps to `publish.<registry>: true`; the importer suggests OIDC |
| `gen.lock` `management.releaseVersion` and `<lang>.version` | Release state ([F38](../02-spec/f38-versioning-and-release.md)) | Seeds `.release-please-manifest.json` when the repo has none |
| `generation.versioningStrategy: automatic|manual` | release-please-driven flow | `manual` is reported: stainlex bumps from Conventional Commits |

### Cannot map

| Speakeasy | Why | What stainlex reports |
|---|---|---|
| Registry sources (`location: registry.speakeasyapi.dev/...`) | Needs Speakeasy credentials; stainlex reads local or URL specs | Error naming the source and asking for a local export. All three Mistral sources are registry references, so a Mistral import stops here until the specs are exported |
| Multiple `inputs` merged into one source, `modelNamespace`, `source:` references | Stainlex reads one spec per config | Error; suggest merging the specs first or one config per spec |
| `generation.fixes.*` and `<lang>.fixFlags.*` | Opt-ins to Speakeasy's own breaking changes; no meaning outside it | Note listing them |
| `management`, `features` blocks | Speakeasy-maintained state | Ignored with a Note |
| `speakeasyVersion` pin | Pins Speakeasy | Note; suggest workspace `generator_version` |
| Language-block style keys with no Stainless key (Mistral examples: `asyncMode`, `flattenRequests`, `maxMethodParams`, `methodArguments`, `responseFormat`, `enumFormat`, `inputModelSuffix`, `httpClientLibrary`, `templateVersion`) | Stainless and stainlex fix these shapes by edition, not per key | Each listed as "no equivalent; the generated surface will differ", with the nearest edition if any |
| `<lang>.compileCommands`, `additionalDependencies`, `additionalScripts` | Build hooks of the Speakeasy pipeline | Reported; dependencies the user added go to custom code |
| `enableCustomCodeRegions` (Enterprise) | Region markers in generated files | Adoption treats region content as custom code; no config |
| SDK hooks (`src/**/_hooks/`) | Speakeasy runtime extension points | Reported as custom code to port by hand |
| `codeSamples` registry publishing | Hosted | Note; stainlex writes code samples into the spec through `openapi.code_samples` ([F36](../02-spec/f36-code-samples.md)) |
| `testing` with licensed contract tests | Hosted feature | Note; stainlex generates its own tests ([F35](../02-spec/f35-tests-and-mock-server.md)) |
| Terraform `x-speakeasy-entity*`, `x-speakeasy-param-*`, plan modifiers | Different Terraform model from Stainless's `resources.*.terraform` | Error per extension when `targets.terraform` is set; otherwise ignored with a Note |

---

## 3. Overlays

Speakeasy merges a source's inputs, then applies its overlays in order, then its transformations
(https://www.speakeasy.com/docs/speakeasy-reference/workflow-file, retrieved 2026-12-24). Mistral's
`python-overlay.yaml` is a single `remove` action on a `deprecated` flag, kept outside the spec so the
TypeScript SDK and the docs still see it. Stainlex has no Overlay input; the importer translates each action
into an `openapi.transforms` entry (`update` → `merge`, `remove` → `remove`) with a `reason` naming the file
and action index. JSONPath filters that the transform target syntax cannot express are reported
(UNCONFIRMED equivalence; the same open point as [from Fern §3](from-fern-v1.md)). A per-target overlay
(Mistral's is Python-only) has no per-target transform in stainlex today; the importer reports it rather
than applying it to every target.

---

## 4. The SDK repositories: adoption differences

- **Baseline.** With persistent edits on, `gen.lock` records `pristine_commit_hash` and `pristine_tree_hash`
  of the last pure generation. That is the cleanest G0 any competitor offers: custom code is the diff from
  that tree to the tip. With persistent edits off (Mistral has `persistentEdits.enabled: "false"`), custom
  code is whatever the patch files and `.genignore` hold.
- **Patch files** in `.speakeasy/patches/` mirror generated paths and are applied after each generation
  (https://www.speakeasy.com/docs/sdks/customize/code/custom-code/custom-code, retrieved 2026-12-24). They can
  be replayed once over stainlex output to seed the integrated branch; conflicts are expected because the
  generated code differs.
- Today `stainlex adopt` expects a Stainless `generated` branch and would refuse these repos as
  `Adoption/ForeignGenerator`. A Speakeasy path is new work (UNCONFIRMED scope).
- **Surface.** The public surface will change (Speakeasy method signatures follow its own flattening rules).
  The report must list it; it cannot promise none.

---

## 5. Worked example: the pinned Mistral folder

| Mistral item | Importer output |
|---|---|
| Three registry sources | **Error** (one per source): export each spec locally, then re-run |
| Three Python targets (`mistralai-sdk` at the root, Azure in `packages/azure`, GCP in `packages/gcp`) | Three configs, or one config with three workspace entries; M19 must say which (one config per spec is today's model) |
| `sdkClassName: Mistral`, `packageName: mistralai`, `envVarPrefix: MISTRAL` | `default_client_name`, `package_name`, `default_env_prefix` |
| `version: 3.14.0` / `releaseVersion: 3.14.0` | Seeds release state |
| `publish.pypi.token` | `targets.python.publish.pypi: true`, with a Note recommending OIDC |
| `python-overlay.yaml` | One transform; Warning that it is Python-only |
| About thirty style keys and nine `fixes` flags | Listed under "no equivalent" |

A user who exports the specs gets a working `stainlex.yml` and a long but mechanical list of style keys whose
effect will change, which is the honest outcome.
