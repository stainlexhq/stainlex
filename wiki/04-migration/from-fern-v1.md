---
title: Moving from Fern — files, concepts and the stainlex.yml mapping
sources:
  - https://buildwithfern.com/learn/sdks/current/overview/project-structure (retrieved 2026-12-24)
  - https://buildwithfern.com/learn/api-definitions/overview/project-structure (retrieved 2026-12-24)
  - https://buildwithfern.com/learn/sdks/legacy/reference/generators-yml (retrieved 2026-12-24)
  - https://buildwithfern.com/learn/sdks/reference/sdk-config (retrieved 2026-12-24)
  - https://buildwithfern.com/learn/api-definitions/openapi/overrides (retrieved 2026-12-24)
  - https://buildwithfern.com/learn/api-definitions/openapi/overlays (retrieved 2026-12-24)
  - https://buildwithfern.com/learn/api-definitions/openapi/extensions/overview (retrieved 2026-12-24)
  - https://buildwithfern.com/learn/sdks/current/overview/custom-code (retrieved 2026-12-24)
  - https://buildwithfern.com/learn/cli-api-reference/cli-reference/general-commands (retrieved 2026-12-24)
  - https://buildwithfern.com/lp/leave-stainless (retrieved 2026-12-24)
  - https://github.com/zylon-ai/private-gpt/tree/a140cf5cc7f1dd70fcf3378c9033d00d2e2205e5/fern (retrieved 2026-12-24; pinned as test/reference/private-gpt-fern-a140cf5c)
retrieved: 2026-12-24
---

# Moving from Fern

Fern is a hosted SDK and docs generator whose generators are Apache-2.0 on GitHub; Postman acquired it in
January 2026 (https://buildwithfern.com/lp/leave-stainless, retrieved 2026-12-24). A Fern user keeps their
configuration in a `fern/` folder in a "source" repository and gets one repository per SDK. This page lists
every Fern file, maps each Fern concept to the `stainless.yml` / `stainlex.yml` vocabulary on the
[key mapping](key-mapping.md) pages, and says what a stainlex importer reports for what it cannot map. Under
[D166](../06-decisions/decision-log-phase-3-v2.md) the importer writes `stainlex.yml`; it never edits the
user's spec. Fern has **two** config generations, the older `generators.yml` and the newer
`sdk-config.yml`; the importer must read both.

Evidence: Fern's docs as cited, plus one pinned real folder, `zylon-ai/private-gpt@a140cf5c` (`fern/`
holding `fern.config.json`, `generators.yml`, `docs.yml`, `docs/` and `openapi/openapi.json`).

---

## 1. The files a Fern user has

| File | Where | What it holds | Importer action |
|---|---|---|---|
| `fern/fern.config.json` | source repo | `organization` and the pinned Fern CLI `version` | Read `organization`; ignore `version` (it pins Fern, not stainlex) and list it in the report |
| `fern/generators.yml` (legacy) | source repo | `api.specs[]` (OpenAPI, AsyncAPI, proto, OpenRPC, Conjure, each with optional `overrides` / `overlays`), `auth-schemes`, `whitelabel`, `metadata`, `readme`, `default-group`, `autorelease`, `replay`, `aliases`, `groups.<name>.generators[]` with `name`, `version`, `config`, `output`, `github`, `metadata`, `snippets` | Main input. See §2 |
| `fern/sdk-config.yml` (current) | source repo | `schemaVersion: sdk-config/v1`, `sdkName`, `source.specs[]`, top-level `client`, `package`, `output`, `replay`, `docs`, `generation`, and `targets[]` (one per language, overriding the top level; `language: mcp` exists) | Main input when present. Same mapping as §2 with different paths |
| `fern/apis/<name>/generators.yml` | source repo | One API per folder (multiple APIs) | One `stainlex.yml` per API, each with its own workspace file. Combined-SDK mode (Fern Enterprise) cannot map: stainlex reads one spec per config (UNCONFIRMED whether M19 will add multi-spec) |
| `fern/openapi/*.yml|json` | source repo | The spec | Becomes the workspace `openapi_spec`; never edited |
| `fern/definition/**` (Fern Definition) | source repo | Fern's own non-OpenAPI format | Cannot read. The report tells the user to run `fern export path/to/openapi.yml` (documented Fern command) first and re-run |
| `overrides.yml` | beside the spec | A partial OpenAPI document merged over the spec, usually carrying `x-fern-*` | Transform (§3) |
| `overlays.yml` | beside the spec | An OpenAPI Overlay 1.0 document (JSONPath `update` / `remove` actions) | Transform (§3) |
| `fern/docs.yml`, `fern/docs/**` (MDX pages, assets, snippets) | source repo | Fern Docs site: instances, custom domain, tabs, navigation, redirects, theme | Not an SDK input; reported as out of scope for the SDK importer, handed to the docs track ([F45](../02-spec/f45-docs-site.md), phase 5) |
| `.fernignore` | each SDK repo | Paths the generator never touches | Maps to `targets.<lang>.keep_files` |
| `.fern/replay.lock` and `[fern-generated]` / `[fern-replay]` commits | each SDK repo | Fern Replay: line-level custom edits re-applied by 3-way merge | Adoption, not config: see §4 |
| `.github/workflows/fern-*.yml` | source repo | `fern check`, `fern generate` in CI | Replaced by the stainlex action workflow ([F40](../02-spec/f40-preview-builds-and-ci.md)); listed for manual deletion |
| `FERN_TOKEN` secret | source repo | Auth for hosted generation | Listed for deletion |

---

## 2. Concept map: `generators.yml` / `sdk-config.yml` to `stainlex.yml`

Fern names below are from the legacy reference unless marked "(sdk-config)".

### Maps directly

| Fern | stainlex.yml / workspace | Notes |
|---|---|---|
| `fern.config.json` `organization` | `organization.name` | Display name may differ from the slug; the importer copies it and flags it for review |
| `api.specs[].openapi` (local path) | `.stainlex/workspace.json` `openapi_spec` | Path re-based to the workspace file |
| `output.location: npm` + `package-name` | `targets.typescript.package_name` | |
| `output.location: pypi` + `package-name` | `targets.python.package_name` (and `project_name` when the import name differs) | |
| `output.location: local-file-system` + `path` | workspace `targets.<lang>.output_path` | private-gpt uses `path: ../../pgpt-sdk/python` |
| `github.repository` (or (sdk-config) `output.github.repository`) | `targets.<lang>.production_repo` | |
| `groups.*.reviewers` | `codeflow.reviewers` | |
| Generator name `fernapi/fern-python-sdk`, `-typescript-sdk`, `-go-sdk` | `targets.python`, `targets.typescript`, `targets.go` | Other languages map to target names that raise `Config/NotYetHonoured` until shipped |

### Maps with a transform

| Fern | stainlex.yml | Transform |
|---|---|---|
| `x-fern-sdk-group-name` + `x-fern-sdk-method-name` on operations | `resources.*.methods.*` (`endpoint: "<verb> <path>"`) | Build the resource tree from group (nested groups become `subresources`) and method name. Operations without them follow stainlex's default grouping and are listed |
| `x-fern-pagination` (global or per operation; cursor / offset with `results` paths) | `pagination[]` scheme + `resources.*.methods.*.paginated` | One `pagination[]` entry per distinct shape; method references by name. Shapes stainlex cannot express are reported per operation |
| `x-fern-streaming` (`stream-condition`, `format: sse|json`) | `resources.*.methods.*.streaming` and `streaming.on_event` | `stream-condition` becomes `param_discriminator`; format chooses the event handling |
| `x-fern-ignore` | `unspecified_endpoints[]` or `resources.*.methods.*.skip` | Ignored operations are left out of `resources`; ignored schemas become an `openapi.transforms` `remove` |
| `x-fern-type-name` | `resources.*.models.*` | Names a schema as a model under its resource |
| `x-fern-parameter-name`, `x-fern-property-name` | `openapi.transforms` `update`, or `x-stainless-naming` when per-language | Renames go into config, not the spec |
| `x-fern-global-headers` | `client_settings.opts.*` with `send_in_header` | Each header becomes a client option; `env` becomes `read_env` |
| `x-fern-idempotency-headers` | `client_settings.idempotency.header` | Only one header is expressible; extras reported |
| `x-fern-retries` (per operation, disable) | `resources.*.methods.*.default_request_options.max_retries: 0` | |
| `x-fern-sdk-variables` | `client_settings.opts.*` with `send_as_path_param` | |
| `x-fern-server-name`, `x-fern-default-url`, `x-fern-base-url-env` | `environments.*`, `client_settings.opts.base_url.read_env` (UNCONFIRMED exact key) | |
| `x-fern-availability`, `x-fern-deprecation` | `resources.*.methods.*.deprecated` / `x-stainless-deprecation-message` equivalent in config | Beta / GA badges have no stainlex meaning; reported as Note |
| `x-fern-examples` | `readme.example_requests` (one default) and, for docs, `x-stainless-examples` semantics via config | Only the first example per operation feeds the README; the rest are reported |
| `x-fern-bearer`, `x-fern-basic`, `x-fern-header`, `auth-schemes` | `security_schemes.*` + `client_settings.opts.*.auth` | Token env names become `read_env` |
| `overrides.yml` | `openapi.transforms[]` (`merge` per JSON path) | The override document is diffed against the spec and emitted as transforms. `x-fern-*` inside it go through this table |
| `overlays.yml` (OpenAPI Overlay 1.0) | `openapi.transforms[]` (`update` → `merge`, `remove` → `remove`) | Stainlex has no Overlay input today. Equivalence of JSONPath targets with transform targets is UNCONFIRMED; unconvertible actions are reported with the action index |
| `autorelease` / `github.mode: pull-request` | Release automation default ([F38](../02-spec/f38-versioning-and-release.md)), `codeflow.publish_packages` | Push and release modes collapse to stainlex's PR-then-release flow; reported as a behaviour change |
| `readme` (endpoint configuration, custom sections) | `readme.example_requests.*` | Custom sections have no key; reported |
| `metadata` (package description, authors, license) | `settings.license`, target package metadata where a key exists | Fields with no key reported |
| `.fernignore` lines | `targets.<lang>.keep_files` | Glob lines are expanded or reported (UNCONFIRMED: `keep_files` takes paths) |

### Cannot map

| Fern | Why | What stainlex reports |
|---|---|---|
| Fern Definition (`fern/definition/`) | Not OpenAPI | `Import/UnsupportedSourceFormat` (proposed code), Fatal, with the `fern export` command |
| AsyncAPI, gRPC / proto, OpenRPC, Conjure specs | Stainlex reads OpenAPI only | Same code; the OpenAPI specs in the same file still import |
| Combined multi-API SDKs (`apis/` listed in one `generators.yml`, Enterprise) | One spec per config | Error naming each extra spec |
| `whitelabel` | Fern hosting feature | Note; nothing to do |
| `aliases`, `default-group`, group names | Fern CLI grouping; stainlex builds the targets in the file | Note listing groups; all generators become targets |
| Generator `version` pins and `fern.config.json` `version` | They pin Fern | Note; suggest workspace `generator_version` for stainlex's own pin |
| Generator `config` keys per language (for example TypeScript `namespaceExport`, `noSerdeLayer`; Python `client_class_name`) | Each needs its own row; many have no Stainless equivalent | Each key listed under the target with "no equivalent" or the nearest key (`client_class_name` → `client_settings.default_client_name` is the one confirmed nearest match, UNCONFIRMED as identical) |
| `x-fern-audiences` | No audience filter in stainlex | Warning per operation; suggest `openapi.transforms` `remove` |
| `x-fern-webhook`, `x-fern-webhook-signature` | Stainlex models webhooks through `webhook_unwrap` methods, not signatures (UNCONFIRMED parity) | Warning |
| `x-fern-explorer`, `x-fern-playground-description` | Docs-only | Note |
| Output to Maven, NuGet, RubyGems, Postman | Targets not shipped / no Postman SDK target | `Config/NotYetHonoured` for the target; Postman points to [F49](../02-spec/f49-postman-collection.md) |
| `snippets` (Fern snippet API) | Hosted | Note |
| Fern Replay patches (`.fern/replay.lock`) | Patch history is in git, not config | Handled by adoption (§4), not the config importer |
| `docs.yml` | Docs site config | Out of scope for SDK import; listed |

---

## 3. Overrides and overlays: bake or translate?

Fern recommends overlays over overrides for OpenAPI, applies overrides first and overlays second, and keeps
both outside the spec (https://buildwithfern.com/learn/api-definitions/openapi/overlays, retrieved
2026-12-24). That matches stainlex's own rule that the spec is read as-is and changed only through config
(`openapi.transforms`, [F5](../02-spec/f05-openapi-transforms.md)). So the importer **translates** them into
transforms with a `reason` naming the source file and line. It never bakes them into the spec, because the
spec may be regenerated by the user's server build.

---

## 4. The SDK repositories: what adoption must learn

A Fern SDK repo differs from a Stainless one in ways [repo adoption](repo-adoption.md) does not yet handle:

- There is **no `generated` branch**. Fern Replay scans history since the last `[fern-generated]` commit and
  records customer commits as patches; `fern-api[bot]` authors regeneration commits
  (https://buildwithfern.com/learn/sdks/current/overview/custom-code, retrieved 2026-12-24).
- So the baseline must be rebuilt differently: the last `[fern-generated]` commit is G0's stand-in, and
  custom code is the diff from it to the tip, plus every `.fernignore` file.
- Today `stainlex adopt` would refuse such a repo as `Adoption/ForeignGenerator`. A Fern adoption path is new
  work (UNCONFIRMED scope; M19 or a later milestone).
- The public surface will differ: Fern and Stainless shape clients differently. Fern itself promises surface
  mirroring as an engineering service, not a tool (https://buildwithfern.com/lp/leave-stainless, retrieved
  2026-12-24). Stainlex should promise only what the [output parity](output-parity.md) check measures: a
  report of every exported symbol that changes.

---

## 5. Worked example: the pinned private-gpt folder

| private-gpt file | Content (paraphrased) | Importer output |
|---|---|---|
| `fern.config.json` | organization `privategpt`, CLI `5.218.2` | `organization.name: privategpt`; Note for the CLI pin |
| `generators.yml` | one OpenAPI spec `openapi/openapi.json`; group `public` with `fernapi/fern-python-sdk` `0.6.2` writing to the local path `../../pgpt-sdk/python` | `targets.python` with `package_name` left for the user (none given: an Error asking for it); workspace `openapi_spec: fern/openapi/openapi.json`, `targets.python.output_path: ../pgpt-sdk/python` (re-based); Note for group and version |
| `openapi/openapi.json` | carries `x-fern-examples` twice | Two example entries; the first per operation offered to `readme.example_requests` |
| `docs.yml` | instance URL and custom domain, three tabs, navigation, redirects | Listed as docs content, not imported |

Result: a `stainlex.yml` with one target, one Error (missing package name) and four Notes. That is the
"least brain work" bar ([P11](../01-principles/principles.md)): one question for the user, everything else
decided or explained.
