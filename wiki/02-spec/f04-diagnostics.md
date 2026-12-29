---
id: F4
title: Diagnostics
status: built
area: core
phase: 1
depends_on: [F2]
stainless_keys: [diagnostics, diagnostics.ignored, "diagnostics.ignored.*", "diagnostics.ignored.*[].reason", "diagnostics.ignored.*[].location", "diagnostics.ignored.*[].target"]
---

# F4 — Diagnostics

**Area: core · Phase 1 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless and reads an unchanged `stainless.yml` natively. A **diagnostic** is a coded finding about the spec, the config or the build. This feature defines the diagnostic object, how every stage reports one, how a user suppresses one, and how a build decides to fail. The CLI ([F42](f42-stainlex-cli.md)), the Studio ([F43](f43-studio.md)) and the language server ([F44](f44-language-server.md)) all show the same diagnostics, produced by this one mechanism (P8).

**Must do**
- **One diagnostic shape.** Each diagnostic carries:
  - `code`: `Category/Name`, e.g. `Endpoint/NotConfigured`.
  - `severity`.
  - `message`: one sentence, in the user's terms.
  - `location`: one or more of a spec location and a config location. A spec location is a file, line,
    column and JSON pointer, taken from [F1](f01-openapi-ingestion.md). A config location is a file,
    line, column and key path.
  - `target`: the language, when the finding applies to one target only.
  - `fix`: a suggested edit, and where possible a machine-applicable patch.
  - `detail` (optional; note, 2026-12-23, M18 task 1311, H-9, design v1 §5.2): what a maintainer needs and a user does not, kept out of `message`: the owner, the phase, the internal reason and the evidence refs. `Unsupported/NotYetWritten` puts its owner and its shape's description there, the key report's `Config/NotYetHonoured` its feature and phase. `pretty` prints it as a `detail:` line under the message only with `--debug`; `--format json` always writes it, as the diagnostic's last key, and leaves the key out when there is none (result schema v7, [F42](f42-stainlex-cli.md)). Stainlex's own field, UNCONFIRMED against Stainless.
- **Four severities**, in decreasing order:
  - **Fatal**: stops the run, and nothing is written.
  - **Error**: Stainless's guidance is to resolve it before a 0.0.1 release.
  - **Warning**: resolve before 1.0.0.
  - **Note**: investigate before 1.0.0.
- **Stable codes.**
  - Every Stainless code is kept with its spelling and severity, so a `diagnostics.ignored` entry
    written for Stainless still matches.
  - Stainless's Misc codes (`OpenAPISpecFatalError`, `NoHTTPMethodFound`, `FormatterCommandError`,
    `LinterCommandError`, `TestCommandError`) have no category prefix, and keep that spelling.
  - Stainlex-only codes always use the `Category/Name` form. Every one of them is listed in
    [Stainlex-only codes](#stainlex-only-codes) below; the
    [diagnostics catalogue](../03-stainless-reference/diagnostics-catalogue.md) lists only Stainless's own.
  - A code, once published, is never renamed or reused.
- **Suppression only by explicit entry (P6).**
  - `diagnostics.ignored.<Code>: true` silences every instance of that code.
  - A list form silences specific instances. Each entry is `{location, reason}` or `{target, reason}`.
  - Stainlex requires a `reason` on list entries and warns when one is missing. Whether Stainless required
    it is UNCONFIRMED.
  - A plain-string entry is Stainless's documented shorthand and cannot carry a reason, so only an object
    entry without `reason` is warned about (D38: whether Stainless requires a reason is UNCONFIRMED).
  - An entry naming both `location` and `target` suppresses only a diagnostic matching both.
  - Fatal diagnostics cannot be suppressed.
  - A suppression that matches nothing is a Note, so stale ignores are surfaced.
  - The `location` format inside `ignored` is UNCONFIRMED: Stainless messages mention `oas_path` and
    `config_path` (S9). Stainlex accepts a JSON pointer into the spec, a config key path, or an
    `<verb> <path>` endpoint string. The [diagnostics catalogue](../03-stainless-reference/diagnostics-catalogue.md)
    must confirm the Stainless form.
- **`fail_on` threshold.**
  - The run exits non-zero when any unsuppressed diagnostic is at or above the threshold.
  - The threshold is `never`, `note`, `warning`, `error` or `fatal`, and the default is `error`, as in the
    Stainless GitHub Action.
  - It is a CLI flag and a CI-action input ([F40](f40-preview-builds-and-ci.md)), not a `stainless.yml`
    key.
- **Collect, don't stop.**
  - Every stage reports all its findings, then the run continues unless one of them is Fatal.
  - Output order is deterministic: by severity, then file, line and code (P3).
- **Machine-readable output.**
  - `--format json` emits the diagnostic list.
  - The same JSON is what the language server and Studio consume.
- **Nothing falls back silently (P6).**
  - Whenever a stage substitutes a default, renames something or skips something, it must emit a
    diagnostic.
  - Examples from the Stainless catalogue: `Name/Collision` (Warning), `Schema/CannotInferName` (Warning)
    and `Endpoint/NotConfigured` (Note).
- **Unhonoured keys.** A documented key that stainlex parses but does not yet honour is a diagnostic
  (`Config/NotYetHonoured`), never a silent drop (P1; [F2](f02-config-file.md)).

**Stainless behaviour honoured**
- The four severities and their release guidance (S9).
- 37 categories plus the Misc fatals (S9). A few of the codes that F1–F19 depend on:

| Code | Severity | Meaning |
|---|---|---|
| `Endpoint/NotConfigured` | Note | An endpoint is in the spec but not in the config, so it is skipped |
| `Endpoint/BothSpecifiedAndUnspecified` | Error | An endpoint is in both `resources` and `unspecified_endpoints` |
| `Model/Recommended` | Note | A schema should be declared as a model |
| `Method/PaginatedWithoutMatchingScheme` | Warning | No pagination scheme matches, so pagination is skipped |
| `Transform/Failed` | Error | A transform step failed |
| `OpenAPISpecFatalError` | Fatal | The spec cannot be parsed |

- `diagnostics.ignored` maps a code to `true` or to a list of `{location|target, reason}` (S3).
- The Action's `fail_on` takes `never`, `note`, `warning`, `error` or `fatal`, default `error`
  ([raw 03 §2](../99-method/raw/03-platform-and-workflow.md)).
- Studio showed details and a fix for each diagnostic. The language server offered quick fixes and an
  "ignore warning" action ([raw 03 §1](../99-method/raw/03-platform-and-workflow.md)).
- Reference: [diagnostics catalogue](../03-stainless-reference/diagnostics-catalogue.md).

**Beyond Stainless**
- Diagnostics include machine-applicable fix patches.
- Unmatched ignores are reported.
- A reason is required on instance-level ignores.

### Stainlex-only codes

These codes do not exist in Stainless. They are the complete set used anywhere in this wiki; a new one is added here before any page uses it. Each is suppressible through `diagnostics.ignored` like a Stainless code, except at Fatal severity.

| Code | Severity | Raised when | Specified on |
|---|---|---|---|
| `Config/NotYetHonoured` | Warning if it enables a target not yet shipped (target skipped); Note if it changes the published OpenAPI spec, not the SDK (F36's keys, task 1375); Error if it changes a generated target's output; Note otherwise | A documented key's owning feature has not shipped | [F2](f02-config-file.md), [key mapping](../04-migration/key-mapping.md) |
| `Config/KeyNotApplicable` | Error; **Warning** for a client option's `send_as_body_param` that some methods cannot apply, and for a README `pagination` slot on an SDK with no paginated method (dated notes below) | A config key is written where it can never apply, so it is ignored: `to` on an `http` method, `endpoint` on an alias method, or a resource key `$client` or `$shared` cannot hold ([D49](../06-decisions/decision-log-phase-1.md), ruling M45) | [F6](f06-resources-and-methods.md) |
| `Config/DiscoveryStep` | Note | `--verbose` is on and a discovery step found the config file; it names the step and the workspace-relative path | [F2](f02-config-file.md) |
| `Config/UndocumentedKey` | Warning; **Error** for an unknown target name ([D18](../06-decisions/decision-log.md)) | A config key or `x-stainless-*` extension appears in no documented Stainless source | [F2](f02-config-file.md), [compatibility mode](../04-migration/compatibility-mode.md) |
| `Migration/AmbiguousConfigFile` | Fatal | More than one candidate config file is found | [F2](f02-config-file.md), [compatibility mode](../04-migration/compatibility-mode.md) |
| `Migration/LeftoverStainlessFile` | Error | A Stainless config or workspace file is still beside `stainlex.yml`; the Stainless file is never read. Raised by the Stainless import when `stainlex.yml` differs from what the Stainless files import to, so nothing is written (M19 design §2.2, §4.5); discovery raises it too, naming each file | [F2](f02-config-file.md) |
| `Migration/NotMigrated` | Fatal; **Warning** when `--config` or a workspace file points at a Stainless-named file | A Stainless config or workspace file is found and there is no `stainlex.yml`: discovery stops and says to run `stainlex init`, with `--config stainless.yml` as the way to keep building; the same code at Warning when an explicit pointer names a Stainless-named file, which is still read (M19 design §2.2, §2.3). Also Fatal from `init`, which guesses no config while a folder below holds a tracked Stainless one (R69) | [F2](f02-config-file.md) |
| `Migration/AmbiguousPlacement` | Note | A key with an ambiguous documented placement is read at one of its candidate locations | [key mapping](../04-migration/key-mapping.md) |
| `Migration/DeprecatedTarget` | Warning; Fatal if `targets.typescript` is also present | `targets.node` is present | [F21](f21-typescript.md), [compatibility mode](../04-migration/compatibility-mode.md) |
| `Migration/HostedServiceKey` | Note | A key tied to a hosted Stainless service is given its local meaning; the F40 action inputs `stainless_api_key`, `org` and `project` raise it too, one Note each (M6 task 550, 2026-11-11) | [key mapping](../04-migration/key-mapping.md) |
| `Adoption/NotStainlessLayout` | Fatal | No `generated` branch, or no integrated branch | [repo adoption](../04-migration/repo-adoption.md) |
| `Adoption/ForeignGenerator` | Fatal | Another generator's markers are present | [repo adoption](../04-migration/repo-adoption.md) |
| `Adoption/StainlessBotActive` | Error | `generated` moved after the freeze, or the Stainless App still has write access | [repo adoption](../04-migration/repo-adoption.md) |
| `Adoption/GeneratedNotIntegrated` | Fatal | Generated commits have not reached the integrated branch | [repo adoption](../04-migration/repo-adoption.md) |
| `Adoption/InputsUnpinned` | Error | The spec and config of the last Stainless build cannot be established | [repo adoption](../04-migration/repo-adoption.md) |
| `Adoption/InputHashMismatch` | Error | A `.stats.yml` hash or endpoint count disagrees with the pinned inputs | [repo adoption](../04-migration/repo-adoption.md) |
| `Adoption/PublicSurfaceDrift` | Error | Generator drift touches the public surface | [repo adoption](../04-migration/repo-adoption.md) |
| `Adoption/CustomCodeChanged` | Fatal | The custom-code invariant does not hold | [repo adoption](../04-migration/repo-adoption.md) |
| `Adoption/StaleReleasePr` | Warning | The open release PR is more than 60 days old | [repo adoption](../04-migration/repo-adoption.md) |
| `Model/SharedUsesUnshared` | Error | A `$shared` model uses a model of a resource, which package `shared` cannot import (Stainless's shared models use only shared models); the patch moves the used models, and what they use, into `$shared` | [F7](f07-models-and-naming.md), [M18 design 2 §8.7](../07-implementation/phase-3/m18-python-go-gaps-design-2-v1.md) |
| `Parity/PublicSurfaceChanged` | Error | One public-surface item differs from the baseline | [output parity](../04-migration/output-parity.md) |
| `Parity/BaselineMissing` | Error | The parity baseline cannot be found | [output parity](../04-migration/output-parity.md) |
| `OAS/Swagger2Upgraded` | Note | A Swagger 2.0 document is upgraded to OpenAPI 3.0 in-process | [F1](f01-openapi-ingestion.md) |
| `OAS/DuplicateOperation` | Fatal | Two combined root specs define the same `method + path` | [F1](f01-openapi-ingestion.md) |
| `OAS/ConflictingComponent` | Error | Two combined root specs define one component name with different content | [F1](f01-openapi-ingestion.md) |
| `OAS/DuplicateKey` | Error | A mapping key appears twice in the spec | [F1](f01-openapi-ingestion.md) |
| `OAS/ExtensionMisplaced` | Warning | An `x-stainless-*` extension sits outside its documented placement | [F8](f08-openapi-extensions.md) |
| `OAS/ExtensionShapeInvalid` | Warning | A catalogued extension's value has the wrong JSON kind and its owner has no code of its own for it; the extension is ignored | [F8](f08-openapi-extensions.md) |
| `OAS/ExtensionOverriddenByConfig` | Note | The config and an `x-stainless-*` extension configure the same thing and no documented code covers it (for example `x-stainless-auth` in `security_schemes` and in `components.securitySchemes`); the config wins | [F8](f08-openapi-extensions.md) |
| `Unsupported/EmptyAdditionalProperties` | Warning | A schema uses `additionalProperties: {}` | [F1](f01-openapi-ingestion.md) |
| `Unsupported/PropertyNames` | Warning | A schema uses `propertyNames` | [F1](f01-openapi-ingestion.md) |
| `Unsupported/NotKeyword` | Warning | A schema uses a `not` other than `{required: [...]}` or an `anyOf` of such sets, the forms generated test values honour (T6, 2026-11-05; `anyOf` form added 2026-11-06) | [F35](f35-tests-and-mock-server.md) |
| `Schema/SiblingKeywordNotApplied` | Warning | A keyword beside a lone `allOf` entry is one the entry's type cannot take: a `pattern` or `format` beside an entry with a different one, or a scalar keyword beside a declared model or shared type (T2, 2026-11-05) | [F7](f07-models-and-naming.md) |
| `Schema/KeywordIgnoredForType` | Warning | A schema keyword cannot apply to the schema's declared `type`, so it is ignored and the schema follows `type`; the message names the keyword and the type. Raised for `properties` or `additionalProperties` beside `type: string` (T18, 2026-11-06). Stainlex-only: Stainless's handling is UNCONFIRMED | [F7](f07-models-and-naming.md) |
| `Schema/NormalizerV1Difference` | Warning | Normalizer V1 is on and one of its documented bugs changes the output at this schema; V2 would not ([D42](../06-decisions/decision-log-phase-1.md)) | [F7](f07-models-and-naming.md) |
| `Config/SchemaViolation` | Error | A config value fails the bundled JSON schema | [F2](f02-config-file.md) |
| `Config/DuplicateKey` | Error | A mapping key appears twice in the config | [F2](f02-config-file.md) |
| `Config/DefaultApplied` | Note | A missing `environments`, `resources` or `readme` is filled with its documented default ([D21](../06-decisions/decision-log-phase-1.md)) | [F2](f02-config-file.md) |
| `Init/RelativeServerUrl` | Note | `init` read a spec from a file whose `servers` entry is a relative URL such as `/api/v3`, which it keeps as written under `environments` with a comment asking for an absolute URL; lint reports `Environment/InvalidURL` until it is made absolute | [F9](f09-config-bootstrap.md) |
| `Init/OptionNotApplied` | Warning | `init` ran in a project that already has its `stainlex.yml` with an option (`--target`, `--org`, `--api`) asking for something the config does not hold; `init` never changes a config, so it names the option and the file to edit | [F9](f09-config-bootstrap.md) |
| `Config/IgnoreWithoutReason` | Warning | A list-form `diagnostics.ignored` entry has no `reason` | [F4](f04-diagnostics.md) |
| `Config/UnusedIgnore` | Note | A `diagnostics.ignored` entry matches nothing | [F4](f04-diagnostics.md) |
| `Config/FatalNotSuppressible` | Error | A `diagnostics.ignored` entry names a Fatal code | [F4](f04-diagnostics.md) |
| `Config/UnverifiedEdition` | Warning | An edition whose changes stainlex has no verified source for is used (UNCONFIRMED, D38) | [F3](f03-editions.md) |
| `Config/GeneratorVersionMismatch` | Error | The running generator differs from the pinned `generator_version` | [F3](f03-editions.md) |
| `Config/EditionsResolved` | Note | `--verbose` is on; it lists the edition of each scope and the switches that are on | [F3](f03-editions.md) |
| `Config/NormalizerV2Unverified` | Warning | The V2 normalizer is on: stainlex implements every documented V1/V2 difference, but undocumented ones may remain ([D34](../06-decisions/decision-log-phase-1.md)) | [F7](f07-models-and-naming.md) |
| `Config/TargetDependencyMissing` | Error | `terraform` or `cli` is enabled without `go`, or `sql` without `python` | [F20](f20-target-contract.md) |
| `Config/InvalidDuration` | Error | A timeout is neither milliseconds nor ISO 8601 | [F12](f12-retries-timeouts-idempotency.md) |
| `Config/MockServerSubstituted` | Note | `settings.mock_server: steady` runs upstream Prism instead ([D11](../06-decisions/decision-log.md)) | [F35](f35-tests-and-mock-server.md) |
| `Transform/MissingCommand` | Error | An `openapi.transforms` entry has no `command` | [F5](f05-openapi-transforms.md) |
| `Streaming/NoYieldHandler` | Warning | A `streaming.on_event` list has no `yield` handler | [F14](f14-streaming-and-websockets.md) |
| `Resource/SharedHasMethod` | Error | A method is declared under `$shared`, which holds models only; it is not generated (ruling M39) | [F6](f06-resources-and-methods.md) |
| `Method/AliasTargetInvalid` | Error | An alias method's `to` is missing, or names a method that is not an `http` method of the same resource | [F6](f06-resources-and-methods.md) |
| `Method/FormUrlEncodedBody` | Note | A form-urlencoded body is encoded with the query rules | [F15](f15-file-uploads.md) |
| `TypeScript/NpmPackageManager` | Note | `package_manager: npm` is used | [F21](f21-typescript.md) |
| `ReadmeExample/TypeCheckFailed` | Error | A generated README example fails to type-check | [F34](f34-readme-and-repo-scaffolding.md) |
| `Snippet/TypeCheckFailed` | Error | A snippet stainlex generates (the default one of a method in SDKJSON, the docs and the MCP tools) fails to compile against its SDK; hand-written `x-stainless-snippets` text is never compiled (ruling R36): `tsc` for TypeScript, pyright for Python, `go vet` for Go. It names the method and the snippet, and the build fails but still writes the SDK (M8 task 717) | [F36](f36-code-samples.md) |
| `MCP/HiddenMethodReachable` | Warning | A method hidden from the generated MCP server with `mcp: false` sends the same request (HTTP method and path) as a method that is not hidden, so code the server runs can still make that request: its gate judges requests, not names. One per hidden method, naming it and every method that sends its request, located at the hidden method. Raised only when the server has the code tool. Stainlex-only: Stainless has no gate (ruling R49, 2026-12-25) | [F31](f31-mcp-server.md) |
| `MCP/ToolNameChanged` | Warning | A method's `mcp.tool_name` cannot be the name of its tool in the generated MCP server as it is, because it holds a character that clients refuse, is longer than 64 characters or is the name of another tool, so the tool has another name. One per tool, naming the method, the configured name and the one it has, located at the `tool_name`. Stainlex-only: what Stainless does with such a name is UNCONFIRMED (M9 task 770, name to confirm, 2026-12-26) | [F31](f31-mcp-server.md) |
| `MCP/OAuthWithoutBearer` | Error | With `oauth_resource_metadata`, the generated MCP server sends its HTTP callers to sign in for a bearer token, and no security scheme of the API takes one from a caller, so no sign-in could succeed: the API has API keys or basic credentials alone, or an OAuth2 scheme whose `clientCredentials` flow the SDK runs itself. Located at `oauth_resource_metadata`; the server refuses to start over HTTP with the same words. Stainlex-only (M9 HTTP review, 2026-12-26) | [F31](f31-mcp-server.md) |
| `MCP/OAuthFlowUnusable` | Error, Warning | With `oauth_authorization_flow`, nobody could sign in to the generated MCP server. An Error when its Cloudflare Worker is generated and the flow lacks an https `authorization_url` or `token_url`, or no security scheme of the API takes a bearer token from a caller, or the client also requires another credential; the Worker then asks for the credentials of the API. A Warning when no Worker is generated (`generate_cloudflare_worker`), because only it runs the flow, and the server on Node then has stdio alone. Located at the key. Stainlex-only (M9 task 759, name to confirm, 2026-12-26) | [F31](f31-mcp-server.md) |
| `ReadmeExample/EndpointNotConfigured` | Error | A README example's `endpoint` is not `"<verb> <path>"` of a configured method, or calls one a generated target leaves out (naming that target), so the README has no example call (rulings M70, M71) | [F34](f34-readme-and-repo-scaffolding.md) |
| `ReadmeExample/MethodSkipped` | Warning | `build --skip-unsupported` left out a method a README example calls, so that target's README calls the `default` example's method instead, else the first method it writes that takes no argument, else writes no call (task 1367, ruling RD-1, UNCONFIRMED: no pinned Stainless output shows it); one per skipped method, naming the method, the replacement and the slots. A config `skip` of such a method stays `ReadmeExample/EndpointNotConfigured` (Error) | [F34](f34-readme-and-repo-scaffolding.md) |
| `Unsupported/NotYetWritten` | Error | A generated target's writer cannot write a shape of the SDK model yet; it names the `target` and the member or the target as a whole, the feature and milestone that write it go to `detail`, and that target is not built (ruling M70). A shape of one method or model names the two ways forward, `skip: [<target>]` on the member or `build --skip-unsupported`, and, when the config declares the member, carries the patch `lint --fix` applies: the member's short form turned into its object form (`expand`), then the target added to its `skip` list (`append`); a pagination scheme's names only the flag (M18 task 1313, design v1 §4.2, §5.2) | [F20](f20-target-contract.md) |
| `Unsupported/Skipped` | Warning | `build --skip-unsupported` (or `preview --skip-unsupported`) left a method or model a target cannot write yet out of that target's SDK, as a config `skip` would: one per member, naming the member, the `target` and why, with the refusal's owner in `detail`. A method that uses a skipped model or an unwritable pagination scheme, and a model that uses a skipped model, is skipped too. The target is still built; the run exits 0 unless a check fails, and `--fail-on warning` makes it 1 (M18 task 1313, design v1 §4.4, §4.5; H-5 (d), H-7 (a), H-8 (a)). A build that writes the docs or the docs index raises one per language instead, which names every method and model that language's pages leave out, or says why it has none (R80) | [F20](f20-target-contract.md) |
| `Unsupported/ConstantNotEmitted` | Note | A target does not emit a `constants.package` value; its writer names the value in `ITargetInspection.unemittedConstants` and core raises one Note per value, at its config key (ruling M70; M5c task 498). No shipped target lacks them: TypeScript emits every one | [F7](f07-models-and-naming.md) |
| `Unsupported/ReadmeBlockOmitted` | Note | A README writer leaves out the code example of a section that calls an SDK method, because the `readme.example_requests` slot it reads is not set, names a method the README cannot call or gives a path argument or required value the writer cannot write, and writing one would invent it (P1: never invent outranks completeness); it names the sections, once per build, at `readme.example_requests`, and none when every block is written. Stainlex-only: the Go target raises it (task 467, reworded by M18 task 1339, UNCONFIRMED) | [F34](f34-readme-and-repo-scaffolding.md) |
| `Unsupported/BehaviourNotWritten` | Warning | A writer does not write a behaviour yet, such as an artefact its language profile does not provide or a client behaviour a preview writer leaves out; in practice only preview writers raise it, though core raises it for any writer whose profile omits an artefact; it names the `target`, the behaviour and the feature and milestone that write it, and the target is still built (ruling ON-25; M4 task 325). A writer moves to shipped only with none on its acceptance fixtures | [F20](f20-target-contract.md) |
| `Method/RequestBodyWithoutContent` | Error | An operation's `requestBody` has no `content`, or an empty one, so the method has no body (ruling M70) | [F6](f06-resources-and-methods.md) |
| `Response/OnlyDefaultResponse` | Error | An operation declares only a `default` response, so it has no success response to type (UNCONFIRMED, D38; ruling M70) | [F6](f06-resources-and-methods.md) |
| `Parameter/StyleNotHonoured` | Warning | A parameter's `style`, `explode` or `allowReserved` differs from what the SDK sends, so the SDK sends its own encoding; it is located at the key and says what is sent instead. Stainlex-only: whether Stainless reads `style` is UNCONFIRMED ([Q22](../06-decisions/open-questions.md), M1b task 38) | [F19](f19-serialisation-and-presence.md) |
| `Build/DependencyFailed` | Error | A target is not built because one it is built on failed its lint or test step: the CLI, when the Go SDK did. One per target, naming both. A Go SDK that is refused raises `Unsupported/NotYetWritten` for the CLI instead. Stainlex-only (M10 task 835, 2026-12-26) | [F30](f30-cli-target.md) |
| `Build/TestsSkipped` | Note | `stainlex build --skip-tests` skipped a target's test step, so its SDK's tests were not run; one per target built, naming the target. The lint step (the type-check) still ran. Stainlex-only: Stainless has no such flag (2026-11-05) | [F42](f42-stainlex-cli.md) |
| `Test/ValueOmitted` | Warning | A generated endpoint test has a value with no valid derivation, so the nearest optional property or parameter holding it is left out of the test with optional params, or, when every holder is required, the test is generated as skipped with the reason; one per left-out entry or skipped test, naming it. Stainlex-only: the rule is UNCONFIRMED against Stainless (ruling T11, 2026-11-05) | [F35](f35-tests-and-mock-server.md) |
| `Test/NotWritten` | Note | A target writer leaves out a generated test or test file because no pin lets it derive what it calls, or a value it needs has none: Go's `client_test.go` and `usage_test.go` call the `readme.example_requests.default` and `headline` examples, so an unset slot, one naming a method the tests cannot call, or a path param with no text leaves the file out; the two streaming client tests of a streaming SDK; and an endpoint test whose path argument has no value. One per test or file, located at its config key or its method's spec node. Stainless requires both slots. Stainlex-only: the Go target raises it (task 466, name to confirm) | [F35](f35-tests-and-mock-server.md) |
| `Toolchain/NotFound` | Error, Warning, Note | Note: PowerShell 7 is not there to parse the docs site's PowerShell samples (M20 task 1553, R73). Error, Warning: a check or conformance step needs an external toolchain (Python, uv or Go) that is neither named by its `STAINLEX_TOOLCHAIN_*` variable nor on `PATH`; the message names the tool and an install hint (uv from astral.sh, Go from go.dev, Python through `uv python install`). Stainlex-only (M4 task 313, 2026-11-10) `build` raises it as a Warning, once per target, when the target's check toolchain (Go; uv, or npm to install the pinned pyright, for Python) is not found: the SDK is still written and its checks are not run (M18 H-17). | [F20](f20-target-contract.md) |
| `Toolchain/EnvironmentUnavailable` | Error, Warning | `build` could not have a target's check environment: the Python uv venv (the SDK's dependencies with its `aiohttp` extra, mypy and the test stack, cached in the user cache directory by the hash of `pyproject.toml` and the lock) or the pinned pyright. An Error under `build --offline` when the environment or pyright is not in the cache, and the target is not written; a Warning when installing or linking it failed, and the SDK is written but not checked. `build --integrate`'s post-merge vet raises the same Warning when the online install of the pinned pyright fails, and vets with mypy instead; offline with pyright not cached it fails the run. It is also the Warning of a TypeScript SDK whose MCP server was written but not checked, because npm could not install the packages of that check or `--offline` found them not in the cache (F31, M9 task 765). The message says what is missing or which install command failed, with its output. Stainlex-only (M18 H-18 (a), task 1350, 2026-12-23) | [F35](f35-tests-and-mock-server.md) |
| `Toolchain/TestDependencyMissing` | Error | `diff --breaking` imports `pytest`, `respx` and `pytest_asyncio` in the Python check environment before any baseline check, and a package that does not import is one Error naming it; the baseline check is then not run, so its tests do not fail 57 times as `Breaking/BaselineTestFailed`. Stainlex-only (M18 task 1354, 2026-12-23) | [F41](f41-breaking-change-detection.md) |
| `Toolchain/VersionMismatch` | Warning | An installed toolchain differs from the version stainlex pins for a step whose output depends on it, so the step does not run on it; the message names the installed and the pinned version. The Go AST merge pins `goGoldenToolchainVersion` for gofmt and `go vet`, and on a mismatch the conflicted Go files fall back to the conflict review. The baseline compile check (F41) still runs on a pyright other than the pinned `pyrightGoldenToolchainVersion` (1.1.399), raising this once per target and reporting only the test errors the baseline does not have. Stainlex-only ([phase 2 plan](../07-implementation/phase-2-plan-v1.md) decision 11; M6 task 563, 2026-11-15; M18 decision H-2 (d), task 1301, 2026-12-16) | [F37](f37-custom-code-preservation.md) |
| `Go/ModulePathConflict` | Error | `targets.go.module_path` and `targets.go.options.go_module_path_override` are both set to different values; the message names both keys. Stainlex-only: Stainless documents the override but no such check (UNCONFIRMED); the rule is F23 acceptance 5 (M5b task 443) | [F23](f23-go.md) |
| `Conformance/ExceptionNowPasses` | Error | A conformance scenario with a `targetExceptions` entry for the target being run passes for that target, so the stale exception fails the run; it is reported in the scenario's failures, not in a build. Stainlex-only (M5 design §3.4, task 401, 2026-11-13) | [F20](f20-target-contract.md) |
| `Go/ConflictingSurfaceOptions` | Error | `targets.go.options.enable_v2` and `targets.go.options.code_style` name different Go surfaces: `enable_v2: true` with `code_style: v1`, or `enable_v2: false` with `code_style: v2`; the message names both keys and values. Stainlex-only: the config reference states what `enable_v2` does but no effect of `code_style` (UNCONFIRMED), so the rule is a literal reading of the two names (M5b task 444) | [F23](f23-go.md) |
| `Breaking/SurfaceChanged` | Error | A surface change is classified breaking; names the old and new symbol, the target and, if known, the config key. Stainlex-only (M6 task 530, 2026-11-10) | [F41](f41-breaking-change-detection.md) |
| `Breaking/BaselineTestFailed` | Error | A baseline public-API test file fails the type check against the new output; one Error per file, naming the file and each failing symbol (M18 task 1354). Stainlex-only (M6 task 530, 2026-11-10) | [F41](f41-breaking-change-detection.md) |
| `Breaking/BaselineMissing` | Note | Detection is on but there is no baseline tag or release branch, so it is skipped (a new SDK). Stainlex-only (M6 task 530, 2026-11-10) | [F41](f41-breaking-change-detection.md) |
| `Breaking/SurfaceUnreadable` | Error | A reader cannot parse a file, so that target's result is incomplete. Stainlex-only (M6 task 530, 2026-11-10) | [F41](f41-breaking-change-detection.md) |
| `Breaking/DetectionNotRun` | Warning | The action's release mode could not detect breaking changes for the repository's target because it has no surface reader, or the repository has no tag for the manifest's version (fix round 4), so the release PR lists no breaks and its version is not bumped for any; never reported as an empty list. Also `stainlex diff`, for an SDK target with no surface reader (the CLI). Names the target. Stainlex-only (M6b task 591 fix round 2, from the 578 review Q1, 2026-11-21) | [F41](f41-breaking-change-detection.md) |
| `Migration/ExportIncomplete` | Error, Warning | `migrate --check-export` finds an item missing from a Stainless export: Error for a missing X1, X2, X6, X7 or X12 item, Warning for X3 and X5 (checklist: M7 design appendix §B). Stainlex-only (M7 task 601, ON-13 item 9, 2026-11-10) | [repo adoption](../04-migration/repo-adoption.md) |
| `Adoption/HostedReferenceInCustomCode` | Error | A file outside the generated tree names a hosted Stainless identifier, which adoption may not rewrite; the message gives the file and line. Stainlex-only (M7 task 601, ON-13 item 9, 2026-11-10) | [repo adoption](../04-migration/repo-adoption.md) |
| `Adoption/NoRegeneratedTree` | Error | `stainlex adopt`'s inputs were confirmed, but step 3 wrote no T1: the build wrote no target, or none the T1 rule picks for the repository (a preview target, a target not built). Nothing is adopted, so the run exits 1 instead of reporting success; the message gives the targets written. Stainlex-only, UNCONFIRMED (M7 task 641 fix round 1, ruling G1, 2026-12-05) | [repo adoption](../04-migration/repo-adoption.md) |
| `Docs/DependencyOutdated` | Warning | The docs site's `package.json`, which is the user's, lacks a package the docs runtime needs or allows it only in too old a version; `fix` is the install command. Only simple ranges are judged. Stainlex-only (M20 task 1554, 2026-12-25) | [F45](f45-docs-site.md) |
| `Docs/ScaffoldKept` | Warning, Note | Note: a scaffold file was not written because the user has their own version of it, or an equivalent, or has deleted it; one per build, naming the deleted files and the files that differ from what stainlex writes. Warning: an interrupted first build may have left a scaffold file half written: it holds only the start of what stainlex writes there, and no build has finished yet. It is kept, as it may be the user's own. Stainlex-only (M20 task 1542, 2026-12-25) | [F45](f45-docs-site.md) |
| `Docs/SiteBuildFailed` | Error | The docs site, which `build` installs and builds in the user's folder, could not be installed or does not build, or the check of the built site stopped; the message holds the end of the output. The files under `src/stainlex/` stay written. Stainlex-only (M20 task 1553, D226) | [F45](f45-docs-site.md) |
| `Docs/IntegrationMissing` | Error, Note | Error: the built docs site has no page of the API reference, because its Astro config does not call `stainlexDocs()`; `fix` holds the two lines to add. Note: this build wrote no site to `dist/`, so its pages were not checked. Stainlex-only (M20 task 1553) | [F45](f45-docs-site.md) |
| `Docs/RouteMissing` | Error | Pages of the API reference, or their Markdown twins, are not in the built docs site; one per build, naming the first ten. Stainlex-only (M20 task 1553) | [F45](f45-docs-site.md) |
| `Docs/SnippetParseFailed` | Error | HTTP samples of the docs site that `bash -n`, or the parser of PowerShell 7 where it is installed, rejects; one per build, naming the first ten with the parser's message. No sample is run. Stainlex-only (M20 task 1553) | [F45](f45-docs-site.md) |
| `Docs/OpenApiTargetMissing` | Note | `openapi.code_samples` or `openapi.code_sample_languages` is set and `targets.openapi` is not enabled, so nothing writes the published spec they change; `detail` gives the lines that add the target. Stainlex-only (M20 task 1547, 2026-12-25) | [F32](f32-openapi-target.md), [F36](f36-code-samples.md) |
| `Docs/SpecBundled` | Note | The spec was read from several files, so the `openapi` target publishes it bundled into one, without their comments and layout. Stainlex-only (M20 task 1556, 2026-12-26) | [F32](f32-openapi-target.md) |
| `Docs/CodeSamplesNotWritten` | Warning, Note | An `openapi` target setting asks for code samples that are not written. Note: every docs tool of `openapi.code_samples` is off; or the number of methods that `skip` the `openapi` target, of methods whose operation only `openapi.transforms` gives, in a file without them, or of operations whose hand-written sample stands in the SDK's place; or, once per cause for each SDK target, curl and PowerShell, the number of methods whose generated sample is left out, in a build that writes the docs site, `sdk.json` or OpenAPI samples (R-N). Warning: a docs tool stainlex does not know, a language of `openapi.code_sample_languages` that no enabled SDK target writes, a file of `options.files` with `code-samples` while `openapi.code_samples` is not set, or the number of operations whose own sample field has a shape no sample can be added to. Stainlex-only (M20 task 1557, 2026-12-26) | [F36](f36-code-samples.md), [F32](f32-openapi-target.md) |
| `Repo/KeepFileKept` | Note | Generation would have deleted or overwritten a `keep_files` or `examples/` path, or a scaffold file the branch already holds (M20 task 1543), so it was carried forward from `generated`'s previous tree; names the path. Stainlex-only (M6 task 550, 2026-11-11) | [F37](f37-custom-code-preservation.md) |
| `Repo/SemanticMergeApplied` | Note | A conflicted file was resolved by the AST merge; names the file and its declarations. Stainlex-only (M6 task 550, 2026-11-11) | [F37](f37-custom-code-preservation.md) |
| `Repo/ConflictPrOpened` | Warning | A conflict PR is open, naming its files: the cherry-pick and the AST merge both failed (the unmerged files), or the pick merged cleanly but failed post-merge vetting (the files the type check flagged; the PR is worded and marked for it, M6b task 570-V). Stainlex-only (M6 task 550, 2026-11-11) | [F37](f37-custom-code-preservation.md) |
| `Repo/MergeVetFailed` | Warning | A generated commit merged onto the integrated branch (cleanly, or by the AST merge), but the merged tree fails the target's type check and vetting finds the failure is the merge's, for one of five reasons it names: the generated code alone passes (and the tree before passes or is empty); custom files the generated code lacks fail, while the generated code fails too; or, where the tree before fails too, the merged tree prints errors it does not, flags files it does not when no error line could be read, or prints no readable error at all. The commit goes to a conflict PR instead of landing; raised also when a merged vetting review's resolution still fails, which keeps it open. Names the commit, the check and the flagged files, and quotes its output. Stainlex-only (M6b task 570-V, 2026-11-21; reasons G2 round 2, 2026-12-06) | [F37](f37-custom-code-preservation.md) |
| `Repo/MergeVetInconclusive` | Warning | Merged trees fail the target's type check only in generated files that also fail in the generated tree alone (and the tree before them passes), so the merges cannot be vetted; the commits land unvetted. One per target per run, naming every such commit and the check. Stainlex-only (M6b task 570-V, 2026-11-21) | [F37](f37-custom-code-preservation.md) |
| `Repo/MergeVetAlreadyFailing` | Warning | The integrated branch already fails the target's type check before a pick, and the merged tree prints no error the tree before does not (unresolved-module errors aside, G2, 2026-12-05; and, for a Python check with unresolved modules, errors of an unknown or untyped kind that follow from an unresolved third-party import in the same file, G2 round 2 fix round 1, 2026-12-06), so the merge did not cause it; the commits land unvetted. One per target per run, naming every such commit and the check. Stainlex-only (M6b task 570-V fix round 1, 2026-11-21) | [F37](f37-custom-code-preservation.md) |
| `Repo/MergeVetEnvironment` | Note | The target's type check cannot resolve modules on this machine (for example `ws` or `dockerode` for a TypeScript SDK) where the tree before a pick already fails; those unresolved-module errors are left out of comparing the merge with its parent, and are listed once per target per run with the check's command. For a Python check (pyright, mypy) it also lists the new errors that follow from an unresolved third-party import in the same file, of an unknown or untyped kind (pyright `reportUnknown*`/`reportUntyped*`, mypy `no-any-unimported`), which were left out as well, under the heading that they are of an unknown or untyped kind in files whose third-party import is unresolved. A module the merged tree or the tree before it holds is local, so an unresolved local module or package, including one the merge removed or renamed, is never left out (fix round 2, 2026-12-06) (G2 round 2, 2026-12-06). Stainlex-only (G2, 2026-12-05) | [F37](f37-custom-code-preservation.md) |
| `Repo/IntegrationPaused` | Note | A conflict PR is open, so this build reached `generated` only and is queued. Stainlex-only (M6 task 550, 2026-11-11) | [F37](f37-custom-code-preservation.md) |
| `Repo/IntegratedBranchStarted` | Note | The integrated branch did not exist, so the first `build --integrate` started it at the new `generated` commit and integrated nothing (no custom code yet); names the branch. Stainlex-only (M6 task 564, ON-42, 2026-11-13) | [F37](f37-custom-code-preservation.md) |
| `Repo/ConflictPrCloseDeferred` | Note | A merged conflict PR is integrated, but the build ran without `--push`, so the review's branches and its local record are kept; a `--push` run closes it. Stainlex-only (M6 task 564, ON-45, 2026-11-13) | [F37](f37-custom-code-preservation.md) |
| `Repo/IntegratedBranchHeldBack` | Note | A paused `--push` build left commits of the integrated branch unpushed: while a conflict PR is open, only the build that closes it pushes the integrated branch, after the custom-code check passes. Stainlex-only (M6 task 564, ON-51, ON-52, 2026-11-13) | [F37](f37-custom-code-preservation.md) |
| `Repo/CustomCodeChanged` | Fatal | The custom-code interdiff is not empty; the local refs are reset and nothing is pushed. Distinct from `Adoption/CustomCodeChanged`, which adoption raises. Stainlex-only (M6 task 550, 2026-11-11) | [F37](f37-custom-code-preservation.md) |
| `Repo/PushRejected` | Error | A fast-forward push was rejected three times; nothing was forced. Stainlex-only (M6 task 550, 2026-11-11) | [F37](f37-custom-code-preservation.md) |
| `Repo/ConfigBranchRecordUnreadable` | Warning | A commit the parent reaches carries a `Stainlex-Config-Branch-Commit` record with no value, even with its continuation lines joined; it names no config branch, so it blocks no merge and is ignored. The message names the commit. Stainlex-only (M6 task 569, ON-64, 2026-11-14) | [F37](f37-custom-code-preservation.md) |
| `Release/UnsupportedOption` | Error | `release-please-config.json` uses a field stainlex does not implement; names the field. Stainlex-only (M6 task 550, 2026-11-11) | [F38](f38-versioning-and-release.md) |
| `Release/ExtraFileNotUpdated` | Warning | An `extra-files` entry was left unchanged because release-please would leave it unchanged: no `x-release-please-version` line or block in it, or no version number in the string at `$.version`; names the file. Stainlex-only (M6b task 572, 2026-11-13) | [F38](f38-versioning-and-release.md) |
| `Release/TitleVersionInvalid` | Error | The edited release PR title is not `release: <semver>` above the current version; the computed version is kept. Stainlex-only (M6 task 550, 2026-11-11) | [F38](f38-versioning-and-release.md) |
| `Release/TitleVersionBelowComputed` | Warning | A title override the release PR keeps (its hidden line present) is below the version the commits now ask for, for example after a later breaking commit; the override is released as the person's choice. Names the PR and both versions. Stainlex-only (M6b task 575, 2026-11-14) | [F38](f38-versioning-and-release.md) |
| `Release/ExtraFileMissing` | Error | A file the config's `extra-files` lists was not found, so its version cannot be bumped; no release PR is planned or opened. Names the file. Stainlex-only (M6b task 575, 2026-11-14) | [F38](f38-versioning-and-release.md) |
| `Release/ComputedVersionMarkerMissing` | Warning | The open release PR's body has no `stainlex:computed-version` line, so an edited title cannot be told apart: the computed version is released and any title override is dropped; putting the line back or editing the title again re-applies it. Names the PR. Stainlex-only (M6b task 575, 2026-11-14) | [F38](f38-versioning-and-release.md) |
| `Release/ExtraFileNotListed` | Note | A file was supplied as an extra file but the config's `extra-files` does not list it, so its version is left unchanged. Names the file. Stainlex-only (M6b task 575, 2026-11-14) | [F38](f38-versioning-and-release.md) |
| `Release/HeadBranchMoved` | Error | The release PR's head branch moved on the remote after the release run read it, so the push of the release files was refused, nothing was forced and the PR was left as it is; names the branch. Stainlex-only (M6b task 591, 2026-11-16) | [F38](f38-versioning-and-release.md) |
| `Release/PlannedFromCommitMissing` | Warning | No merged release PR of the manifest's version records the `next` commit it was planned from (a release made before stainlex, or a body edited by hand), so the commits since the release are listed from its tag; after a squash merge `next` does not contain that tag and released commits are listed again. Names the version and the tag. Stainlex-only (M6b task 591 fix round 1, 2026-11-16) | [F38](f38-versioning-and-release.md) |
| `Release/PlannedFromCommitUnreachable` | Warning | The merged release PR of the manifest's version records a `next` commit that the clone does not hold or `next` does not contain (`next` was rewritten), so the commits since the release are listed from its tag and released commits may be listed again. Names the version, the commit and the tag. Stainlex-only (M6b task 591 fix round 2, 2026-11-21) | [F38](f38-versioning-and-release.md) |
| `Release/ReleaseBranchDiverged` | Error | The release branch holds commits that `next` does not and that no release made (a hotfix pushed straight to it). A release PR built from `next` would undo them on merge (P5), so none is built or updated and nothing is pushed; they are never merged automatically. Names each commit (short hash and subject) and says to bring them into `next` first. A release commit (its subject a release title, with or without GitHub's ` (#N)` squash suffix) and a merge that brought one in are the release's own. Stainlex-only (M6b task 591 fix round 3, 2026-11-21) | [F38](f38-versioning-and-release.md) |
| `Release/CliNotBumped` | Note, Warning or Error | A Go SDK was released, but the CLI built on it was not raised to the version. A Note when `go_sdk_version` pins it, or the release is a prerelease and the CLI requires a stable version; a Warning when `targets.cli.production_repo` or `cli_path` is not set, or the CLI imports the SDK by another module path; an Error for anything else: the checkout of the CLI is not usable or has no `next`, Go cannot load the version within five minutes, the CLI does not build with it, or the push is refused. The SDK's release stands, and running the job again does only what is left. Stainlex-only (M10 task 833, 2026-12-26); name provisional | [F38](f38-versioning-and-release.md) |
| `Release/CliNotInstallable` | Warning | The CLI's `go.mod` replaces a module, or its `go.sum` has no line for one it requires, such as a Go SDK that is not released yet, so `go install` would fail; no release PR is opened or updated. Stainlex-only (M10 task 833, 2026-12-26); name provisional | [F38](f38-versioning-and-release.md) |
| `Publish/OidcRequiresUv` | Error | PyPI OIDC is asked for on an SDK that does not use uv. Stainlex-only (M6 task 550, 2026-11-11) | [F39](f39-publishing.md) |
| `Action/ForkPreviewReadOnly` | Note | A fork PR's preview ran without write tokens, so it produced artefacts only and no branches. Stainlex-only (M6 task 550, 2026-11-11) | [F40](f40-preview-builds-and-ci.md) |
| `Action/CommitMessageUnreadable` | Warning | `merge` cannot parse an edited commit-message block, or finds two blocks for one SDK, so the computed message is used for every SDK; names the block's line and the fault. Stainlex-only (M6 task 550, 2026-11-11; widened by M6b task 590, 2026-11-15) | [F40](f40-preview-builds-and-ci.md) |
| `Action/GuessConfigWithoutAssist` | Note | `guess_config` is set and the assist plugin is off: in `build` mode `stainlex init` drafted the config when none existed (TypeScript target only), else the existing config is used and `init` did not run; other modes use the existing config. Stainlex-only (M6 task 550, 2026-11-11; wired 2026-12-06) | [F40](f40-preview-builds-and-ci.md) |
| `Action/InputNotUsed` | Note | An action input is set but the mode that ran does not use it, so it had no effect; names the input. `github_token` is named too in `build` mode, which pushes with the checkout's own git credentials. Stainlex-only (M6 task 586, 2026-11-14) | [F40](f40-preview-builds-and-ci.md) |
| `Action/ConfigBranchNotMerged` | Note | `merge` ran with `merge_branch` unset, so the merged build was integrated and no config branch's custom code was copied onto the integrated branch. Stainlex-only (M7 close, task C-branch-merge fix round 1, 2026-12-08) | [F40](f40-preview-builds-and-ci.md) |
| `Action/SyncBranchStale` | Note | `sync` mode fetched a spec equal to the base branch's while the spec-sync branch still holds a different one, so it committed nothing and left the branch and its pull request as they are; names the branch. Stainlex-only (M6b task 592, 2026-11-15) | [F40](f40-preview-builds-and-ci.md) |
| `Action/ArtefactPackFailed` | Error | `preview` could not package one target's artefact (the npm tarball, the Python wheel and sdist, or the Go module commit), so that target has no install from the CI artefacts. Stainlex-only (M6 task 587, 2026-11-14) | [F40](f40-preview-builds-and-ci.md) |
| `Action/PushMergesRefused` | Note | `push` mode cannot integrate the push's merges one by one: a merged pull request with the action's own preview comment came with any other merged pull request, previewed or not, or its merge is not the pushed tip (names every one in commit order, marking those not previewed); or the push event lists 2048 or more commits, so it may be truncated. The run fails and neither `merge` nor `build` runs. Stainlex-only (M6b task 589, 2026-11-16; widened 2026-11-21) | [F40](f40-preview-builds-and-ci.md) |
| `Action/PreviewCommentNotPosted` | Note | The fork-safe comment job posted nothing and did not fail: no comment document was found in `output_dir`, or no open pull request is still at the run's head commit (a newer push or a close overtook the run); names the reason. Stainlex-only (M6b task 589, 2026-11-16) | [F40](f40-preview-builds-and-ci.md) |
| `Action/CommitMessageNotComputed` | Warning if the parent side of the diff does not build (located at the parent's first failure, with a fix naming F41's break detection); Note otherwise | `build` could not compute its commit message from the SDK model diff ([F38](f38-versioning-and-release.md)), so each generated commit carries the fixed `chore: update generated SDK` and the release type may be understated; names the reason. Raised on the repository's first commit (a full checkout with no parent to diff from, Note), when the parent side of the diff does not build, as on a push that fixes a broken config (Warning), and when the checkout side does not build, which fails the build anyway (Note). A shallow checkout without the parent fails with `buildBaseMissing` instead. Stainlex-only (M7 follow-up, 2026-12-06; Warning added in its fix round 1) | [F40](f40-preview-builds-and-ci.md) |
| `Monitor/CheckFileInvalid` | Error | A check or environments file fails its schema or is not YAML; names the path and the rule | [F48](f48-stainlex-monitor.md) |
| `Monitor/CheckNameDuplicate` | Error | A second file declares a name already used | [F48](f48-stainlex-monitor.md) |
| `Monitor/JsonPathUnsupported` | Error | An assertion or extraction path is outside the subset | [F48](f48-stainlex-monitor.md) |
| `Monitor/ScheduleInvalid` | Error | A duration or cron expression does not parse or is out of range | [F48](f48-stainlex-monitor.md) |
| `Monitor/OperationUnknown` | Error | `call` names no method of the SDK model; names the nearest | [F48](f48-stainlex-monitor.md) |
| `Monitor/OperationNotFound` | Warning | A `request` step with `matchesSchema` matches no spec path | [F48](f48-stainlex-monitor.md) |
| `Monitor/ApiModelUnavailable` | Error | `call` or `matchesSchema` with no loadable spec and config | [F48](f48-stainlex-monitor.md) |
| `Monitor/ResponseSchemaMissing` | Warning | The operation has no JSON schema for the received status | [F48](f48-stainlex-monitor.md) |
| `Monitor/EnvironmentVariableMissing` | Error | A `{{env.NAME}}` the check uses is unset; the check is skipped | [F48](f48-stainlex-monitor.md) |
| `Monitor/LiteralSecret` | Warning, Error | A literal value where a secret belongs (design §4): Warning for the loader and `monitor run`, Error when `monitor bundle` refuses it, since a deploy artefact never holds a literal secret (M16, 2026-12-12) | [F48](f48-stainlex-monitor.md) |
| `Monitor/SlackWebhookMissing` | Error | `slack.webhook` is not an `{{env.NAME}}` reference | [F48](f48-stainlex-monitor.md) |
| `Monitor/StateUnreadable` | Warning | The state file exists but does not parse or validate; treated as empty | [F48](f48-stainlex-monitor.md) |
| `Monitor/ScheduleBelowRunnerMinimum` | Warning | `init --ci` with a check scheduled below the runner's 5 minutes | [F48](f48-stainlex-monitor.md) |
| `Monitor/InitTargetExists` | Error | `init` would overwrite a file | [F48](f48-stainlex-monitor.md) |
| `Monitor/InitParameterIdCollision` | Error | `init` for a serverless target finds an environment name it cannot use: two names that differ only in non-alphanumeric characters (one CloudFormation parameter id), a name with an empty or taken id, or a name that starts with `STAINLEX_MONITOR_DEPLOY_`, which the deploy script keeps for its own variables; nothing is written | [F48](f48-stainlex-monitor.md) |
| `Monitor/ImportFileInvalid` | Error | An import file is not JSON or not a recognised Runscope shape | [F48](f48-stainlex-monitor.md) |
| `Monitor/ImportTargetExists` | Error | The importer or generate would overwrite a file, or `monitor bundle --out` names a file or a directory that is not empty | [F48](f48-stainlex-monitor.md) |
| `Monitor/RunscopeRequestFailed` | Error | A Runscope API request got no answer, an error status, or a body that is not the expected shape | [F48](f48-stainlex-monitor.md) |
| `Monitor/RunscopeTokenMissing` | Error | `import runscope --bucket` found no token in the `--token-env` variable | [F48](f48-stainlex-monitor.md) |
| `Monitor/GenerateMethodSkipped` | Warning | `monitor generate` left out a `list` or `retrieve` method it could not write a step for | [F48](f48-stainlex-monitor.md) |
| `Monitor/ReportFileUnwritable` | Error | `monitor run` could not write the HTML run report; the run's result is still printed and the state kept | [F48](f48-stainlex-monitor.md) |
| `Monitor/EnvironmentUnknown` | Error | The environment a check names (its own or `--environment`) is neither in `environments.yml` nor in the SDK model; the check is skipped | [F48](f48-stainlex-monitor.md) |
| `Monitor/BundleScriptUnsupported` | Error | `monitor bundle --target cloudflare-workers` finds a `before` or `after` script; or an `aws-lambda` bundle with a script finds no Deno, no seeded `DENO_DIR`, or a Deno that is not a Linux x86-64 executable | [F48](f48-stainlex-monitor.md) |
| `Monitor/BundleTooLarge` | Error | the AWS bundle's function and layer exceed 250 MB unzipped (L-QUO), or the Workers bundle exceeds the 64 MiB uncompressed script cap (W-LIM, G11) | [F48](f48-stainlex-monitor.md) |
| `Monitor/BundleRuntimeMissing` | Error | `monitor bundle` finds no prebuilt runtime for the target in `@stainlex/monitor-runners`' `dist/runtime`: a broken install (name to confirm, 1060) | [F48](f48-stainlex-monitor.md) |
| `Monitor/RunLeaseHeld` | Warning | a run could not take the run lease; it ran nothing | [F48](f48-stainlex-monitor.md) |
| `Monitor/StateConflict` | Warning | the state changed since the run read it; this run's state was not written | [F48](f48-stainlex-monitor.md) |
| `Monitor/StateUnwritable` | Error | the state store failed to write; the run's report and Slack stand | [F48](f48-stainlex-monitor.md) |
| `Monitor/UsedCheckUnknown` | Error | A `use` step names a check that no valid check file in the directory declares, directly or through another check's `use`; the check is left out | [F48](f48-stainlex-monitor.md) |
| `Monitor/UsedCheckCycle` | Error | `use` steps run in a cycle (a check uses itself, or A uses B and B uses A); each check in the cycle is left out | [F48](f48-stainlex-monitor.md) |
| `Monitor/DenoPlatformUnsupported` | Error | `monitor setup`: no pinned Deno build exists for this operating system and architecture | [F48](f48-stainlex-monitor.md) |
| `Monitor/DenoDownloadMismatch` | Error | `monitor setup`: a downloaded Deno archive's sha256 differs from the pinned digest | [F48](f48-stainlex-monitor.md) |
| `Monitor/DenoLibraryMismatch` | Error | `monitor setup`: a package's integrity differs from the pinned lock, or the frozen cache refused it | [F48](f48-stainlex-monitor.md) |
| `Monitor/DenoSetupFailed` | Error | `monitor setup`: a download or `deno cache` failed, or a target path exists that setup did not create (not a directory, or a directory without its marker) and was left untouched; names the URL, the exit or the path | [F48](f48-stainlex-monitor.md) |
| `Monitor/HistoryUnwritable` | Warning | a run record or failure detail cannot be written to the history store | [F48](f48-stainlex-monitor.md) |
| `Monitor/HistoryConflict` | Warning | the history summary changed since the run read it | [F48](f48-stainlex-monitor.md) |
| `Monitor/HistoryUnreadable` | Warning | `monitor dashboard` or the quorum cannot read a history summary | [F48](f48-stainlex-monitor.md) |
| `Monitor/DashboardUnwritable` | Warning | the dashboard cannot be written | [F48](f48-stainlex-monitor.md) |
| `Monitor/AlertChannelUnknown` | Error | a check's `alerts:` names a channel `monitors/config.yml` lacks | [F48](f48-stainlex-monitor.md) |
| `Monitor/AlertSecretMissing` | Error | a channel's `{{env.NAME}}` secret is unset, so nothing was sent | [F48](f48-stainlex-monitor.md) |
| `Monitor/AlertDeliveryFailed` | Error | a channel did not deliver a message for any reason but an unset secret; the delivery's reason says why | [F48](f48-stainlex-monitor.md) |
| `Monitor/BundleChannelUnsupported` | Error | `monitor bundle` finds an email channel in a Workers bundle | [F48](f48-stainlex-monitor.md) |
| `Monitor/HeartbeatFailed` | Warning | a heartbeat ping failed | [F48](f48-stainlex-monitor.md) |
| `Monitor/QuorumUnavailable` | Warning | the quorum could not be read or claimed; the location alerts alone | [F48](f48-stainlex-monitor.md) |
| `Monitor/StepUnconverted` | Warning | a check holds an `unconverted` step | [F48](f48-stainlex-monitor.md) |
| `Monitor/CheckUnconverted` | Note | a check holds an `unconverted` list | [F48](f48-stainlex-monitor.md) |
| `Monitor/ConditionUnresolved` | Error | `monitor run`: a condition block's `if` names a `{{variable}}` with no value when the block is reached; the block's step fails as `unresolvedVariable` and the check fails there (M17 design 2 §8.3) | [F48](f48-stainlex-monitor.md) |
| `Postman/ConverterMissing` | Error | `postman generate`: the pinned converter is not set up (no marker matching the pinned lock in the converter directory); names `stainlex postman setup`; exit 2 | [F49](f49-postman-collection.md) |
| `Postman/ConversionFailed` | Error | `postman generate`: the converter refused the OpenAPI document (`result: false`, or an error naming a document fault); names the converter's reason; exit 1 | [F49](f49-postman-collection.md) |
| `Postman/ConverterSetupFailed` | Error | `postman setup`: `npm ci` did not start, timed out or failed (an integrity that differs from the lock among them), the installed converter is not the pin, `NPM_CONFIG_REGISTRY` is not an http or https URL, or the target exists and setup did not create it (left untouched); names npm's exit and first error line, never a credential; exit 1 | [F49](f49-postman-collection.md) |
| `Postman/CollectionFileInvalid` | Error | `postman push`: the collection file fails the Postman collection v2.1 schema (or is not JSON, or is over Postman's 100 MB); names the JSON Pointer of the first error, never the value found there; exit 1 | [F49](f49-postman-collection.md) |
| `Postman/CollectionFileMissing` | Error | `postman push`: no `*.postman_collection.json` under `--out`; names `stainlex postman generate`; exit 2 | [F49](f49-postman-collection.md) |
| `Postman/RequestUnmatched` | Warning | `postman generate`: a converter request matches no SDK method and no spec operation (a fault in the verb-and-path key on one side); names the request and its key. A request for an operation no method binds is dropped and counted, with no diagnostic (PC-4). | [F49](f49-postman-collection.md) |
| `Postman/MethodNotConverted` | Warning, Note | `postman generate`: a kept SDK method has no request. Warning: no converter request matches its key (a key fault). Note: a resource's WebSocket method, which Postman collections v2.1 cannot hold; names the method | [F49](f49-postman-collection.md) |
| `Postman/AuthVariableUnbound` | Note | `postman generate`: a security scheme no client option supplies keeps the converter's auth placeholder (`{{bearerToken}}`, `{{apiKey}}`), one per variable; or a bound Basic or digest scheme has no option for its username or password, one per role; names the variable or the role, never a value | [F49](f49-postman-collection.md) |
| `Postman/EnvironmentNamesCollide` | Error | `postman generate`: two SDK environments whose names reduce to the same file-name slug would write one environment file; names both and the file; exit 2 | [F49](f49-postman-collection.md) |
| `Postman/AuthKeywordUnsupported` | Note | `postman generate`: a Basic scheme sends a custom `Authorization` keyword with base64 on, which Postman's `basic` auth cannot write; the collection sends `Basic` | [F49](f49-postman-collection.md) |
| `Postman/ApiKeyMissing` | Error | `postman push`: the environment variable that holds the Postman API key (`POSTMAN_API_KEY`, or the one `--api-key-env` names) is unset or empty; names the variable, never a value; checked before any request; exit 2 | [F49](f49-postman-collection.md) |
| `Postman/AccessDenied` | Error | `postman push`: Postman answered 401 or 403; the key is wrong or revoked, or lacks Editor access to the collection; names the route and the status, never the key; exit 1 | [F49](f49-postman-collection.md) |
| `Postman/CollectionNotFound` | Error | `postman push`: Postman has no collection with the UID (a 404, or a 400 whose error says not found), without `--create`; names the UID and both fixes (import the file once, or `--create --workspace <id>`); exit 1 | [F49](f49-postman-collection.md) |
| `Postman/RateLimited` | Error | `postman push`: Postman answered 429 after two retries, asked for a wait over 60 s, or the monthly quota is spent (`serviceLimitExhausted`, `RateLimit-Remaining-Month: 0`); names the route and the wait or the quota; exit 1 | [F49](f49-postman-collection.md) |
| `Postman/RequestFailed` | Error | `postman push`: a Postman API request got no answer (refused, timed out), an error status other than the above, a response body that is not the expected shape, or a request body (the merged collection) over 100 MB, refused before sending (the file's own size check is `Postman/CollectionFileInvalid`); names the route, the status and Postman's error name, never the key or a body; exit 1 | [F49](f49-postman-collection.md) |
| `Postman/RequestKept` | Warning | `postman push`: a request in the remote collection matches no generated request by its verb and path (a request the team added by hand, or one whose operation left the spec); it is kept at its place and sent back unchanged. Names the request and its key; `--prune` removes it instead, with no diagnostic (design 2 §6, PC-12) | [F49](f49-postman-collection.md) |
| `Status/ConfigInvalid` | Error | `status.yml` fails its schema; names the line and key | [F50](f50-status-page.md) |
| `Status/LiteralSecret` | Error | A secret is written out instead of `{{env.NAME}}` | [F50](f50-status-page.md) |
| `Status/SecretMissing` | Error | A named environment variable is not set. Names the part that is off because of it; the rest runs | [F50](f50-status-page.md) |
| `Status/HostsNotSeparate` | Error | Admin and page have the same host; backup or monitor history is inside the public store; or the feed can be read without a key | [F50](f50-status-page.md) |
| `Status/SharedProvider` | Warning | Page or admin share a provider or name server with a host named in the monitor's feed | [F50](f50-status-page.md) |
| `Status/NodeTooOld` | Error | Node is older than 24.15 | [F50](f50-status-page.md) |
| `Status/DatabaseUnusable` | Error | Missing, damaged, locked by another server, or on a network disk | [F50](f50-status-page.md) |
| `Status/SchemaStepFailed` | Error | An upgrade step was rolled back; names the version to return to | [F50](f50-status-page.md) |
| `Status/StoreWithoutConditions` | Error | The public store ignored a conditional write | [F50](f50-status-page.md) |
| `Status/StoreOnlyFromGoogle` | Warning | A store is `gs://`: it opens only on Google's machines, so `--without-admin` will not work from a laptop. Advises S3 or the R2 store | [F50](f50-status-page.md) |
| `Status/PublishFailed` | Error | A file could not be written; the last good page stays | [F50](f50-status-page.md) |
| `Status/PublishContended` | Warning | Five passes in a row met another writer | [F50](f50-status-page.md) |
| `Status/PublicAddressWrong` | Warning | The public address does not serve the store's front page, type, cache or cross-origin header | [F50](f50-status-page.md) |
| `Status/ForeignFile` | Warning | A published file was changed by someone else; it was put back | [F50](f50-status-page.md) |
| `Status/EmergencyTakenIn` | Note | Changes written without the admin were added | [F50](f50-status-page.md) |
| `Status/EmergencyConflict` | Error | A file in `emergency/` does not fit or cannot be read; waits for a person | [F50](f50-status-page.md) |
| `Status/EmergencyFieldRefused` | Error | `--without-admin` was given something that must not be public, or that this action does not take | [F50](f50-status-page.md) |
| `Status/NotCaughtUp` | Warning | Automatic steps are waiting for the store; names them | [F50](f50-status-page.md) |
| `Status/DatabaseBehind` | Error | The database is older than the page and no restore was started; nothing is published | [F50](f50-status-page.md) |
| `Status/OldPagesMissing` | Warning | `publish --to` could not copy older pages; gives the number | [F50](f50-status-page.md) |
| `Status/ModelTooNew` | Error | `--without-admin` found a page written by a newer stainlex; prints the command to use | [F50](f50-status-page.md) |
| `Status/AdminUnreachable` | Error | The CLI got no answer; prints the same command with `--without-admin` | [F50](f50-status-page.md) |
| `Status/FeedQuiet` | Warning | The monitor's feed is older than three intervals | [F50](f50-status-page.md) |
| `Status/CheckUnknown` | Warning | A component names a check the feed does not have, or one that cannot run | [F50](f50-status-page.md) |
| `Status/ProxyNotTrusted` | Warning | Requests carry `X-Forwarded-For` and `trustedProxies` is 0 | [F50](f50-status-page.md) |
| `Status/AlwaysOnline` | Note | Cloudflare serves the page; its Always Online setting must be off | [F50](f50-status-page.md) |
| `Status/AlertFailed` | Warning | The team could not be alerted on one channel | [F50](f50-status-page.md) |
| `Status/SignInMethodInvalid` | Error | A shared Microsoft issuer, a missing domain, an issuer that does not answer as itself | [F50](f50-status-page.md) |
| `Status/BackupMissing` | Warning | No good backup in the last day | [F50](f50-status-page.md) |
| `Status/DrillDue` | Note | No rehearsal of `--without-admin` in 90 days | [F50](f50-status-page.md) |
| `Import/AmbiguousSource` | Fatal | `init` / `migrate`: the markers of more than one import source were found; lists each source with its markers; fix "Pass `--from <source>`." (M19 design appendix §6.2) | [F46](f46-stainless-migration.md) |
| `Import/UnsupportedSourceFormat` | Fatal | the import source's API is not OpenAPI (a Fern Definition, AsyncAPI, proto, OpenRPC or Conjure); names the vendor's export command | [F46](f46-stainless-migration.md) |
| `Import/SpecNotLocal` | Error | the import source's spec is hosted or in a registry; fix "Export the spec into the repository and re-run with `--spec`." | [F46](f46-stainless-migration.md) |
| `Import/MultipleApis` | Error | the import source holds more than one API or spec; fix "Pick one with `--api <name>`, run once per API in the directory that will hold its config." | [F46](f46-stainless-migration.md) |
| `Import/MissingValue` | Error | a required value the import source lacks and the spec cannot supply; names the key to add | [F46](f46-stainless-migration.md) |
| `Import/UntranslatableOverlay` | Error | an OpenAPI Overlay action has no `openapi.transforms` equivalent; names the file, the action index and why | [F46](f46-stainless-migration.md) |
| `Import/NoEquivalent` | Warning | an import-source setting with no stainlex meaning, so the output may differ; fix "The generated SDK will differ here; compare with `stainlex diff`." | [F46](f46-stainless-migration.md) |
| `Import/PartialMapping` | Warning | an import-source item mapped with loss (first example only, one idempotency header, an expanded glob); names what was kept | [F46](f46-stainless-migration.md) |
| `Import/Guessed` | Note | keys of an imported config filled from the spec bootstrap; one Note listing the keys | [F46](f46-stainless-migration.md) |
| `Import/NotImported` | Note | an import-source item that is hosted-only, a vendor pin or docs content, with no effect on the SDK; says where it belongs (F45, a checklist step, nothing) | [F46](f46-stainless-migration.md) |
| `Import/ForeignAnnotationsUnread` | Note | raised by `build`'s extension scan, not by an import: the spec carries `x-fern-*` or `x-speakeasy-*` names that no config reflects; one Note per prefix, with the count; fix "Run `stainlex migrate --from <source>` to preview what they map to, then add the config." | [F8](f08-openapi-extensions.md) |
| `CLI/CommandNameCollision` | Error | two commands, or two command groups, of the generated CLI have one kebab-case name; names both config paths and stops the `cli` target; fix: rename one, or set `cli.enabled: false` on the methods of one. Stainlex-only (M10 task 793, design §3.1); name provisional | [F30](f30-cli-target.md) |
| `CLI/GoModuleUnresolved` | Error | the generated CLI has no Go module path to import the Go SDK by, or none of its own, or its Go SDK has no `package_name`, so the `cli` target is not built; names the key: the `production_repo` and `options.go_module_path_override` of `targets.go` or `targets.cli`. Stainlex-only (M10 task 793, design §4.2); name provisional | [F30](f30-cli-target.md) |
| `CLI/GoModulePathNotAllowed` | Error | `targets.cli.options.go_module_path_override` or `go_sdk_package`, or a path derived from another key, is no module path Go allows (it starts with `https://`, or holds a space or another character Go refuses), so the `cli` target is not built; names the key, the path and a right example. Stainlex-only (M10 second review M1, 2026-12-26); name provisional | [F30](f30-cli-target.md) |
| `CLI/BinaryNameNotAllowed` | Error | `targets.cli.binary_name`, or the name derived for it, cannot be the folder of a Go command (a space, a slash, or a first or last character that is no letter or digit), so the `cli` target is not built; names the key and what is allowed. Stainlex-only (M10 lane A review M1, 2026-12-25); name provisional | [F30](f30-cli-target.md) |
| `CLI/GoSdkVersionMismatch` | Error | the version the generated CLI requires the Go SDK at (`targets.cli.options.go_sdk_version`, or the SDK's release) has another major version than the SDK's module path, or is no whole version, which Go refuses to read in a `go.mod`; names both values and where each is set. Stainlex-only (M10 lane A review I2, 2026-12-25); name provisional | [F30](f30-cli-target.md) |
| `CLI/GoVersionTooLow` | Error | `targets.cli.options.go_language_version` is lower than the Go version the generated CLI's modules declare (1.24.4, from `cli-docs` v3.1.0), or lower than the version its Go SDK declares, so the module would not build under `-mod=readonly` and the `cli` target is not built; names the key and the lowest version. Stainlex-only (M10 ruling R45, 2026-12-25); name provisional | [F30](f30-cli-target.md) |
| `CLI/HomebrewTapInvalid` | Error | `targets.cli.publish.homebrew` has no `tap_repo`, or one that is not `owner/repository`, so the release has no tap to push the cask to and the `cli` target is not built. Stainlex-only (M10 task 820, 2026-12-26); name provisional | [F30](f30-cli-target.md) |
| `CLI/HomebrewNotSigned` | Note | `targets.cli.publish.homebrew` is set and `publish.macos` is not, so Homebrew installs a macOS program that is not signed, which macOS blocks; fix: set `publish.macos`. Stainlex-only (M10 release review, 2026-12-26); name provisional | [F30](f30-cli-target.md) |
| `CLI/DerivedName` | Note | the CLI's repository or binary name was derived, not set; raised on every run, because a published module path and binary name are permanent; names the derived values and the keys that pin them (`targets.cli.production_repo`, `targets.cli.binary_name`). Stainlex-only (M10 D209, task 793); name provisional | [F30](f30-cli-target.md) |

2026-12-12: five serverless-runner codes added (M16, task 1003).

2026-12-25 (M10, task 793): `CLI/CommandNameCollision`, `CLI/GoModuleUnresolved` and `CLI/DerivedName` added, raised by the CLI target's writer; names provisional (M8 task 731). `CLI/GoVersionTooLow` (R45), `CLI/GoSdkVersionMismatch` (review I2) and `CLI/BinaryNameNotAllowed` (review M1) added the same day.

2026-12-12 (import hardening, the maintainer's ruling on Runscope subtests): `Monitor/UsedCheckUnknown` and `Monitor/UsedCheckCycle` added, raised by the check-file loader for the new `use` step; names provisional.

2026-12-12 (M16 task 1011, review fix round 1): `Monitor/BundleRuntimeMissing` added; `Monitor/LiteralSecret` widened to Warning, Error for `monitor bundle`; the raise sites of `Monitor/BundleScriptUnsupported`, `Monitor/BundleTooLarge` and `Monitor/ImportTargetExists` widened.

2026-12-13 (release 0.1, task 1112): four `monitor setup` codes added, `Monitor/DenoPlatformUnsupported`, `Monitor/DenoDownloadMismatch`, `Monitor/DenoLibraryMismatch` and `Monitor/DenoSetupFailed`, specified on F48; names to confirm (1153).

2026-12-17 and 2026-12-18 (F49, tasks 1404–1418): the `Postman/*` codes added, specified on [F49](f49-postman-collection.md) and raised by `postman setup`, `generate` and `push` (design §2.5, §3; design 2 §4–§6); every name was confirmed by the maintainer on 2026-12-17 and 2026-12-18 and applied in code (see the [names page](../07-implementation/phase-3/f49-postman-names-to-confirm-v1.md)).

2026-12-18 (M17, task 1201): thirteen monitor-gap codes added, specified on F48 (M17 design appendix §E), the rows from `Monitor/HistoryUnwritable` to `Monitor/ConditionUnresolved`; names confirmed by the maintainer on 2026-12-15 (see the [names page](../07-implementation/phase-3/m17-monitor-gaps-names-to-confirm-v1.md)). The appendix's Info for `Monitor/CheckUnconverted` is the catalogue's Note.

2026-12-25 (M19, task 1516): `Migration/LeftoverStainlessFile` added (Error), first raised by the Stainless import's resume check; task 1501 raises it from discovery.

2026-12-25 (M19, task 1501): `Migration/NotMigrated` added (Fatal, Warning for an explicit pointer to a Stainless-named file); discovery now raises `Migration/LeftoverStainlessFile` too.

2026-12-25 (M19, task 1501, follow-up): `Config/WorkspaceFileShadowed` retired. Discovery reads only `.stainlex/workspace.json`, and `Migration/LeftoverStainlessFile` names a `.stainless/workspace.json` beside it (and `Migration/NotMigrated` one alone), so the same file never has two findings.

2026-12-25 (M19, task 1507): the eleven `Import/*` codes added, raised by the importers of `stainlex init` and `stainlex migrate` (M19 design appendix §6.2); `Import/ForeignAnnotationsUnread` is raised by `build`'s extension scan. Names to confirm on the M19 design appendix 2 §15 (`Import/*` or `Migration/Import*`).

2026-12-25 (M11, task 844): each row's "Raised when" is also its code's meaning in the generated catalogue, which `stainlex explain <code>` prints with the code's severities and owner; it prints no fix, because a fix belongs to one diagnostic and not to its code. A blank cell fails `tools/generate-diagnostic-catalogue.mjs`. In the `Migration/HostedServiceKey` meaning, the action's API key input reads "the hosted API key", because the hosted-name guard bans its identifier in product source (phase 3 plan §10 row 26).

2026-12-25 (M11 lane C, finding C-1): `Toolchain/EnvironmentUnavailable` (Error) also reports a Go check of `build --offline` that needs a module or toolchain the module cache lacks; before, the check downloaded it. `--offline` now reaches every process a build or diff starts.

**Dated 2026-12-11 (F48).** The Monitor/* family: the 16 rows at the end of the table above, from the M13 design appendix §E; **dated 2026-12-11 (task 951)** `Monitor/RunscopeRequestFailed` and `Monitor/RunscopeTokenMissing` follow them, raised by the Runscope bucket pull; **dated 2026-12-11 (task 970)** `Monitor/GenerateMethodSkipped` follows, raised by `monitor generate` (the name is provisional, on the names page, task 990). **Dated 2026-12-11 (task 941)** `Monitor/ReportFileUnwritable` follows, raised by `monitor run` when the `--report-file` cannot be written (name provisional, task 990). **Dated 2026-12-11 (final review)** `Monitor/EnvironmentUnknown` follows, raised by `monitor run` pre-flight when a named environment resolves nowhere, instead of falling back to the spec's first server (name provisional, task 990).

**Out of scope**
- The meaning of each individual code. Each code is specified by the feature that raises it.
- Severity overrides. A user cannot promote a Note to an Error in config, except through `fail_on`.

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- `fail_on`: https://github.com/stainless-api/upload-openapi-spec-action, retrieved 2026-10-28.

**Acceptance**
1. A config with `diagnostics: { ignored: { Model/Recommended: true } }` copied from a Stainless project
   suppresses exactly those Notes, and no others.
2. A list-form ignore with a `location` that no longer matches produces one Note naming the stale entry.
3. With `--fail-on warning`, a build with one unsuppressed Warning exits non-zero and still writes its
   output. With the default threshold, the same build exits zero.
4. `--format json` output for the same inputs is byte-identical across two runs.
5. An attempt to ignore `OpenAPISpecFatalError` is itself an Error.

**Dated notes.** The dated and status notes of this page (2026-11-07 to 2026-12-23, including the M3 patch, the M0 and M1a status) moved to [F4 dated notes](f04-diagnostics-notes.md) to keep this page under its budget.

**Note, 2026-12-24 (M18 net effect).** M18 (Python and Go gaps): every diagnostic names what to do and keeps detail behind `--debug` (task 1311), repeated Notes are grouped in every report (1315), `build --skip-unsupported` skips and warns (1313) and a blocked target always exits 1 (1314), the Python and Go check environments report `Toolchain/*` codes (1350, 1354), breaking messages name the change (1361), and a `targets.<t>` key is judged by its owning target at any depth (1337, 1376). See the [M18 proof page](../07-implementation/phase-3/m18-python-go-gaps-proof-v1.md).

2026-12-29 (F50, task 1721): thirty `Status/*` codes added, owner [F50](f50-status-page.md), from the status page's design appendix 2 §H; the rest are added by the tasks that raise them.

---

**Depends on:** [F2](f02-config-file.md) · **Used by:** every stage
**Applies:** [P1, P3, P6](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

