import { cliHonouredKeys } from './cli-honoured-keys.constant.js';
import { mcpHonouredKeys } from './mcp-honoured-keys.constant.js';
import { pythonHonouredKeys } from './python-honoured-keys.constant.js';
import { typescriptOptionHonouredKeys } from './typescript-option-honoured-keys.constant.js';
import { stainlexHonouredKeys } from './stainlex-honoured-keys.constant.js';

/**
 * The config keys M0 honours: every one of them changes the generated SDK exactly as Stainless's
 * does.
 *
 * @remarks
 * Ruling R2 of the M0 plan, in the key-ownership pattern syntax (`*` is one name in a user-defined
 * map, `[]` each sequence item). Where R2 says a key's *entries* are honoured, the entry pattern is
 * listed as well (`environments.*`, `resources.*.models.*`, `resources.*.methods.*`): that is the
 * shorthand form, a name mapped to a string. An entry written in object form still has each of its
 * own keys reported unless that key is listed below (the model keys from task 16, the method keys
 * from task 18).
 *
 * The `diagnostics.ignored` keys are the F4 ignore rules, read by `DiagnosticIgnoreRuleService`.
 *
 * `settings.per_endpoint_security`, `settings.normalizer`, `prefer_title_over_refnames` and
 * `targets.typescript.options.package_manager` are the edition opt-out keys task 4 reads.
 * `settings.prefer_title_over_refnames` is the ambiguous placement of `prefer_title_over_refnames`,
 * read with `Migration/AmbiguousPlacement` (M1a task 15).
 *
 * The model, casing and constants keys are F7's (M1a task 16): a model's object form, with
 * `deduplicate` and `force_params_generation` read since M1b task 36; `$shared`; `standalone_api`
 * and `use_namespace_in_type_names`, read into inferred type names; the three `custom_casings`
 * forms; `constants.package`; and `settings.suggest_all_potential_models`, which widens the
 * `Model/Recommended` candidates (M1b task 36, erratum 36-R2). `settings.sort_schema_properties` is
 * F7's too (M18 tasks 1329 and 1368): the SDK model orders every model's and params object's fields
 * as Stainless does, for every target, unless it is `false`, which keeps spec order.
 *
 * The resource-tree keys are F6's (M1a task 18): `$client`, `subresources` (nested to any depth;
 * every `resources.*` pattern also matches a sub-resource), a resource's `description`, `custom`,
 * `skip`, `only` and `deprecated`, and a method's object form: `type`, `endpoint`, `to` (an alias),
 * `skip`, `only`, `deprecated` and `document`. The SDK model itself refuses what it reads but cannot
 * build yet: a `websocket` or `webhook_unwrap` method under `$client`. `models` under a
 * sub-resource are read like a top-level resource's (F7, M1b task 31).
 *
 * The `websocket` method keys are F14's (M2b task 75): `path`, the three schema URIs,
 * `description` and `summary` (MB-13), and `settings.require_websocket_dependencies` (MB-6). Each
 * variant reports the keys it cannot apply: an `http` or `alias` method's `path` and schema URIs are
 * `Config/KeyNotApplicable` and its `description` and `summary` `Config/NotYetHonoured`; a
 * `websocket` method's `endpoint`, `to` and HTTP keys are `Config/KeyNotApplicable` and its
 * `deprecated` and `document` `Config/NotYetHonoured`. `event_name_separator` stays unhonoured: it
 * has no TypeScript meaning (MB-7).
 *
 * `targets.python.package_name`, `targets.python.project_name` and
 * `targets.python.options.python_version_range` are F22's (M4 task 325): the Python skeleton writes
 * the import package, the distribution name (`package_name` when unset) and `requires-python`
 * (`>= 3.9` when unset). The three `client_settings.python.default_http_limits` keys are F22's too
 * (M5a task 411): the Python writer writes them into `_constants.py`'s `httpx.Limits`.
 * `targets.python.options.use_uv` (the uv or Rye tooling and pyproject form), `settings.python.license_classifier`
 * (the licence's classifier) and `targets.python.options.standardwebhooks_extra_name` (the Standard Webhooks
 * extra, written with the webhooks resource) are F22's too (M5a task 430). Every
 * other Python key still reports: `use_eager_iterables`, `websockets_extra_name` (WebSockets are refused) and
 * the other per-language README overrides. `readme.example_requests.python.raw_streaming_response` is
 * honoured: the Python README's streaming response example calls it, else the `raw_response` slot's
 * call (`type`, `endpoint`, `params`, `assign_to` and `response_property`).
 *
 * `targets.go.package_name`, `targets.go.module_path`, `targets.go.options.go_module_path_override`
 * and `targets.go.options.go_language_version` are F23's, written by the Go walking skeleton (M4
 * task 326): the root package's name, the module path (`module_path`, else the override, else
 * `github.com/<org>/<repo>` from `targets.go.production_repo`, M5b task 443; both set and different is
 * `Go/ModulePathConflict`) and the `go` directive. `targets.go.options.enable_v2` is F23's too (M5b
 * task 444): `true` selects the v2 surface and anything else v1 (`SurfaceSelectionService`).
 * `targets.go.options.escape_html_in_json` is F23's (M5b task 457): the fallback JSON encoder's
 * `SetEscapeHTML(<value>)` in `requestconfig.go`, `true` by default.
 * `targets.go.options.client_name` is F23's too (M5b task 460): it names the client struct and its
 * `New<Name>` constructor (`resolveGoClientName`). Every other `targets.go` key still reports:
 * `code_style` (its meaning is UNCONFIRMED), `option_package_name`, `back_compat_options_field_name`,
 * `nullable_map_items` (honoured by design §3.2, but nothing writes them yet and no pin shows their
 * output: follow-up 460-K, re-owned to phase 3 on `f23-go-status.md`, 2026-12-06), and
 * the four §3.2 options whose effect is not stated exactly: `union_property_getters` and
 * `path_param_encoding` only off their documented default `true` (`documentedDefaultKeys`),
 * `subtle_union_naming` and `remove_params_suffix` (no documented default) whenever set.
 *
 * `targets.node` and `targets.node.package_name` are F21's (M2c task 103): the deprecated `node`
 * target is read as `typescript` (`Migration/DeprecatedTarget`), so its `package_name` names the
 * TypeScript package. Its other keys keep their owners' findings, judged as their `targets.typescript`
 * twins'; `targets.node.options.browser.state` joins with the browser guard (task 117).
 *
 * `targets.*.production_repo` and `targets.*.keep_files` are F37's (M6 task 557): `build --integrate`
 * checks the output path is a clone of the production repository and commits onto `generated` with
 * the kept paths carried forward. Plain `build` has nothing to keep and does not read them.
 * `organization.github_org` is F37's too (M18 task 1374): `resolveProductionRepo` files a bare
 * `production_repo` under it, so the Python docstring links and the Go module path name
 * `<github_org>/<repo>`; a `production_repo` that names its organisation wins, and `github_org`
 * alone derives no repository (both UNCONFIRMED past the pins, where they always agree). It has no
 * effect on TypeScript output, which writes no repository link; it is honoured in the one list because
 * the key is not per-target, as `targets.*.production_repo` is not.
 *
 * `settings.license` (both forms, with `name`, `contents` and `extension`) and `settings.file_header`
 * are F34's (M2c task 130): the licence file and the comment at the top of every generated source file.
 *
 * The streaming keys are F14's (M2b task 71, M2-Q41): the top-level `streaming.on_event` handlers,
 * read into the SDK model's `streamingHandlers` and checked there, and a method's `streaming` block,
 * read into its `streaming`. Its `method_name` stays unhonoured, because it names a separate method
 * only in Go and Ruby and has no TypeScript output (MB-7), and its
 * `synthesize_event_and_data_properties` keeps the D22 Warning.
 *
 * A `webhook_unwrap` method's keys are F17's (M2b task 79): `event_types`, `webhook_key_opt` in
 * both forms, `discriminator`, and `description` and `summary` (MB-13), reported on the other
 * variants as the websocket keys are; a `webhook_unwrap` method's `endpoint`, `to` and HTTP keys
 * are `Config/KeyNotApplicable` and its `document` `Config/NotYetHonoured`.
 * `resources.*.document` is F34's (M2c task 129): `false` leaves the resource out of `api.md`.
 *
 * The parameter, envelope and accounting keys are F6's (M1a task 19): a method's
 * `positional_params`, `unwrap_response` and `body_param_name` (each `Config/NotYetHonoured` on an
 * alias, which takes its target's, and `body_param_name` on a method without a body that is not an
 * object), `settings.positional_params`, `settings.unwrap_response_fields`,
 * `settings.unwrap_multiproperty_response_fields` and `unspecified_endpoints`.
 *
 * `security_schemes.*.x-stainless-auth` is F8's (M1a task 20): its `scheme_keyword` and
 * `disable_base64` are read into the SDK model's security schemes, winning over the spec's
 * `x-stainless-auth`.
 *
 * `security` and the rest of `security_schemes.*` are F11's (M2a task 40): an entry that sets `type`
 * replaces the spec scheme whole, and `security` replaces the spec's root list. `authorizationUrl`
 * and the authorization-code and implicit flows generate nothing (F11 must-do), and `refreshUrl`
 * is unused because a client-credentials grant issues no refresh token (RFC 6749 section 4.4.3).
 *
 * `client_settings.opts.*.auth.role` and `client_settings.opts.*.nullable` are F11's and F10's (M1b task 42):
 * the part of the credentials an option supplies, and whether it may be left out.
 *
 * `client_settings.default_client_name`, `client_settings.default_env_prefix` and an option's
 * `description`, `example` and `default` are F10's (M2a task 24): the class name and the
 * environment-variable prefix, each falling back to `organization.name`; the option's doc comment;
 * a test and snippet value, read into the SDK model only until F34 and F35 write it; and the value
 * the option resolves to after its argument and its environment variable. The SDK model refuses an
 * `example` or `default` that is not a value of the option's `type` with `Config/NotYetHonoured`
 * (stainlex's own refusal; whether Stainless converts or rejects such a value is UNCONFIRMED).
 *
 * An option's `server_variable` is F10's (M2a task 25): the `{var}` it fills in the chosen
 * environment URL at construction, percent-encoded. The SDK model raises `Environment/InvalidURL`
 * for an environment URL with a `{var}` no option fills (ruling N7, D82) and for one that does not
 * parse once each `{var}` is replaced, and `Environment/ProtocolRelativeURL` for one starting `//`.
 *
 * An option's `send_in_header`, `send_as_query_param`, `send_as_body_param` and
 * `send_as_path_param`, and `client_settings.default_headers` with every header name under it, are
 * F10's (M2a task 26): the option's value is sent on every request as that header, query
 * parameter, body property or path parameter, and the default headers on every request. How a
 * target writes each transport is UNCONFIRMED (ruling N6, D82). The SDK model refuses a second
 * transport key on one option, and a default header whose value is not a string, with
 * `Config/NotYetHonoured`.
 *
 * A resource's `default_request_options.headers`, with every header name under it, is F10's (M2a
 * task 27): the headers are sent on every request of that resource and of its sub-resources, the
 * nearest resource's value winning for one name (UNCONFIRMED). The SDK model refuses a header whose
 * value is not a string, and the key under `$client`, with `Config/NotYetHonoured`, and reports it
 * under `$shared`, which has no methods, with `Config/KeyNotApplicable`.
 *
 * `client_settings.default_timeout`, `client_settings.default_retries` with its `max_retries`,
 * `initial_delay_seconds` and `max_delay_seconds`, and a method's `default_request_options` with its
 * `timeout` and `max_retries` are F12's (M2a task 28): the client's timeout and retry policy, and a
 * method's own, which a per-request option beats and which beat the client's. The SDK model raises
 * `Config/InvalidDuration` for a timeout that is neither a non-negative integer of milliseconds nor
 * an ISO 8601 duration of days, hours, minutes and seconds, and refuses a method `timeout: null`, and
 * an alias's own `default_request_options`, with `Config/NotYetHonoured` (ruling N8). A resource's
 * `default_request_options` keys other than `headers` stay unhonoured.
 *
 * `client_settings.idempotency` and its `header` are F12's (M2a task 29): every non-GET request
 * sends its idempotency key, `stainless-node-retry-<uuid4>` unless the caller gives one, in that
 * header, the same key on every attempt. Without `header`, no key is sent.
 *
 * `client_settings.omit_stainless_headers` is F18's (M2a task 32): when `true`, no request sends the
 * platform headers, `X-Stainless-Retry-Count` or `X-Stainless-Timeout`; the `User-Agent` is still
 * sent. It is `false` when unset.
 *
 * `targets.typescript.options.browser` with its `state`, `message` and `headers` (every header name
 * under it), and `targets.node.options.browser.state`, are F21's (M2c task 117): the client's browser
 * guard and the headers it sends only from a browser-like runtime. `disallow` is the default (M2-Q26).
 * The node key is read through its `targets.typescript` twin once the node target is renamed (task
 * 103); the SDK model reads only `targets.typescript`. A browser header whose value is not a string
 * is `Config/NotYetHonoured`, as a default header's is.
 *
 * `targets.typescript.options.enable_treeshaking` and its `targets.node` twin are F21's (M5c task 507):
 * `true` writes the base resource classes, `src/tree-shakable.ts` and the doubled generated tests; unset or
 * `false` writes what the target wrote before the option. The node key is read through its
 * `targets.typescript` twin once the node target is renamed (task 103).
 *
 * `targets.typescript.options.mcp_server.instructions` is F31's (M9 task 746): the generated MCP server gives its text to
 * the model after its own. So is `oauth_resource_metadata` with its two keys (M9 task 752): over HTTP the server tells
 * clients where to sign in. The rest of `mcp_server` is too (M9 task 740, D198): `McpServerKeyReportService` says what a key
 * with no effect of its own does instead.
 *
 * The `mcp` keys of a resource and of a method are F31's (M9 tasks 743 and 770): `mcp: false` hides a method from the
 * generated MCP server, and `tool_name`, `description` and `tags` are those of its endpoint tool.
 *
 * `query_settings.array_format` and `query_settings.nested_format` are F19's (M1b task 38; M2a
 * tasks 47 and 48, which supersede ruling R22): every value is honoured, carried in the SDK model's
 * `querySettings` and sent by the runtime's query encoder.
 *
 * `multipart_settings` and `multipart_settings.array_format` are F19's keys, applied by F15 (M2b task
 * 67, M2-Q21, M2-Q44): every value is read into the SDK model's multipart settings, and unset means
 * `brackets`, TypeScript's default.
 *
 * The `pagination` keys and a method's `paginated` are F13's (M1b task 43): each scheme, single or in
 * a list, is read into the SDK model's page schemes, and its `request` and `response` fragments
 * with their `x-stainless-pagination-property` blocks are checked there. A single scheme's keys
 * (`pagination.name`) match the `pagination[]` patterns, because `KeyPathService` reads them as the
 * list's first item.
 *
 * The README keys the writer renders are F34's (M2c task 132), carried in the SDK model since task 128:
 * `readme_title`, `screencast`, `include_stainless_attribution`, `client_settings.default_client_example_name`,
 * and each example slot the writer shows with the keys it reads. Every rendered slot's `type`,
 * `endpoint` and `params`; `assign_to` and `response_property` on `default` and `headline` (the usage
 * example assigns and logs the result), `assign_to` on `errors` and `pagination` (the caught error's
 * result and each item); and `errors.example_properties`. Task 133a adds the `streaming` slot's and
 * the `file_uploads` slot's `type`, `endpoint` and `params`, and `file_uploads.file_param` and
 * `file_path`. M3 task 233 adds the `streaming` slot's `assign_to` (the stream variable's name) and a
 * method's `docs.response_property`, checked against the response before build. A slot key the
 * writer does not read, such as `retries.assign_to`, stays `Config/NotYetHonoured` (P1), as does
 * every `example_types` key: the section's text is not sourced, so it is re-owned to phase 2 (D86).
 *
 * `targets.openapi` and its `options.files` are F32's (M20 task 1547), read into the SDK model's
 * `openapiPublication`. `openapi.code_samples` and `openapi.code_sample_languages` are not listed:
 * they are honoured only when the OpenAPI target is generated (`UnhonouredKeyReportService`).
 *
 * The `openapi.transforms` keys are the F5 transform entries, applied by `SpecTransformService`.
 * `openapi.transformations` is their deprecated spelling, with the same child keys: validation
 * copies it under `transforms` when `transforms` is unset, so the same entries are applied
 * whichever spelling the file uses, and an unknown argument is reported under either.
 *
 * The test keys are F35's (M2c task 121): a method's `skip_test_reason` (the string, or the
 * per-language map's `typescript` or `node` entry) writes both its endpoint tests as skipped with
 * that reason, on an `http` or `alias` method (a `websocket` or `webhook_unwrap` one reports it
 * `Config/KeyNotApplicable`, OD-52); `settings.disable_mock_tests`, and its deprecated spelling
 * `settings.disable_tests` that validation copies onto it with `Config/Deprecated` (TS-7), write
 * every endpoint test as skipped; `settings.mock_server` raises `Config/MockServerSubstituted`,
 * because stainlex runs Prism (D11); and `organization.upload_spec` is honoured as "bundle the
 * spec", which `scripts/mock-spec.json` does whatever its value (TS-12, P8), with
 * `Migration/HostedServiceKey` (OD-52). UNCONFIRMED against Stainless: `typescript` winning over
 * `node` in the map, a method's reason winning over `disable_mock_tests`, and the skip comment's
 * wording.
 * `client_settings.opts.*.required_in_tests` is honoured from M2c task 122: the generated test client
 * sets the option. Which options the test client sets beyond it (the credential options of one
 * satisfiable security alternative, `IClientModel.testCredentialOptionNames`) and the rule for
 * choosing that alternative are stainlex's own, UNCONFIRMED against Stainless (D38).
 *
 * `targets.typescript.publish.npm` with its `auth_method` and `release_environment` are F39's (M6
 * task 579): the TypeScript output carries `.github/workflows/publish-npm.yml` and `bin/publish-npm`,
 * the job runs in the named environment, and `access-token` (the default) raises
 * `TypeScript/PublishingWithoutOIDC`. `targets.node.publish.npm` (boolean only) is read as its twin.
 *
 * `targets.typescript.publish.jsr` with its three keys is F39's (2027-01-01): the TypeScript output carries
 * `jsr.json`, `.github/workflows/publish-jsr.yml` and `bin/publish-jsr`. `targets.node.publish.jsr` is its twin.
 *
 * `targets.python.publish.pypi` with its `auth_method` and `release_environment` are F39's (M6 task
 * 580): the Python output carries `.github/workflows/publish-pypi.yml` and `bin/publish-pypi`, the
 * job runs in the named environment, `api-token` (the default) raises `Python/PublishingWithoutOIDC`
 * and `oidc` without uv raises `Publish/OidcRequiresUv`. `publish.pypi.package_name`, the deprecated
 * `project_name`, is read when that is absent and raises `Python/PyPiPackageNameDeprecated`.
 *
 * `codeflow.publish_packages` and `codeflow.release_environment` are F39's (M6 task 582):
 * `publish_packages: false` publishes to no registry, so no publish workflow, script or release doctor
 * is written; `release_environment` is the environment of a publish job whose registry names none.
 * Their effect on any file is UNCONFIRMED against Stainless (release workflow observed, section 8).
 *
 * `codeflow.reviewers`, `targets.*.publish.release.prerelease` and `targets.*.publish.github.release_assets`
 * with each entry's `name` and `path` are F38's and F39's (M6 tasks 575, 576 and 591): the action's
 * `release` mode reads them for the target whose `production_repo` names the repository, requests the
 * reviewers on the release pull request, marks the forge release a pre-release, and uploads each asset
 * under its `name` (a bare path under its file name). Release mode is the only place they have meaning;
 * `build` does not read them.
 *
 * `targets.*.publish.release.branch` is F38's (M6-H): `resolveReleaseBranch` takes it before
 * `production_repo`'s `#branch` and `main`, and every reader of a release branch calls it:
 * `build --integrate` (the integrated branch before a first release), the `diff --sdk-repo` baseline
 * and the release mode (task 591, once it adopts the resolver). `preview` reads the key alone for its base, for
 * `typescript`, `python` and `go`.
 */
const stainlessHonouredKeys: readonly string[] = [
  'organization.name',
  'organization.docs',
  'organization.contact',
  'organization.security_contact',
  'organization.security_policy_url',
  'organization.security_policy_terms',
  'organization.github_org',
  'codeflow.code_owners',
  'codeflow.detect_breaking_changes',
  'codeflow.publish_packages',
  'codeflow.release_environment',
  'codeflow.reviewers',
  'environments',
  'environments.*',
  'client_settings.opts.*.type',
  'client_settings.opts.*.read_env',
  'client_settings.opts.*.auth.security_scheme',
  'client_settings.opts.*.auth.role',
  'client_settings.opts.*.nullable',
  'client_settings.opts.*.required_in_tests',
  'client_settings.opts.*.description',
  'client_settings.opts.*.example',
  'client_settings.opts.*.default',
  'client_settings.opts.*.server_variable',
  'client_settings.opts.*.send_in_header',
  'client_settings.opts.*.send_as_query_param',
  'client_settings.opts.*.send_as_body_param',
  'client_settings.opts.*.send_as_path_param',
  'client_settings.default_headers',
  'resources.*.default_request_options.headers',
  'client_settings.default_timeout',
  'client_settings.default_retries',
  'client_settings.default_retries.max_retries',
  'client_settings.default_retries.initial_delay_seconds',
  'client_settings.default_retries.max_delay_seconds',
  'resources.*.methods.*.default_request_options',
  'resources.*.methods.*.default_request_options.timeout',
  'resources.*.methods.*.default_request_options.max_retries',
  'client_settings.idempotency',
  'client_settings.idempotency.header',
  'client_settings.omit_stainless_headers',
  'client_settings.default_client_name',
  'client_settings.default_env_prefix',
  'query_settings',
  'query_settings.array_format',
  'query_settings.nested_format',
  'multipart_settings',
  'multipart_settings.array_format',
  'resources.*.models',
  'resources.*.models.*',
  'resources.*.models.*.type',
  'resources.*.models.*.openapi_uri',
  'resources.*.models.*.deduplicate',
  'resources.*.models.*.force_generation',
  'resources.*.models.*.force_params_generation',
  'resources.*.models.*.param_model',
  'resources.*.models.*.to',
  'resources.*.models.*.deprecated',
  'resources.*.models.*.skip',
  'resources.*.models.*.only',
  'resources.*.standalone_api',
  'resources.*.use_namespace_in_type_names',
  'resources.$shared',
  'custom_casings',
  'custom_casings.*',
  'custom_casings.*.initialism',
  'custom_casings.*.snake',
  'custom_casings.*.pascal',
  'custom_casings.*.capital',
  'custom_casings.*.camel',
  'custom_casings.*.singular',
  'custom_casings.*.plural',
  'constants',
  'constants.package',
  'settings.suggest_all_potential_models',
  'settings.sort_schema_properties',
  'resources.*.methods',
  'resources.*.methods.*',
  'resources.*.methods.*.type',
  'resources.*.methods.*.endpoint',
  'resources.*.methods.*.to',
  'resources.*.methods.*.skip',
  'resources.*.methods.*.only',
  'resources.*.methods.*.deprecated',
  'resources.*.methods.*.document',
  ...mcpHonouredKeys,
  'resources.*.methods.*.positional_params',
  'resources.*.methods.*.unwrap_response',
  'resources.*.methods.*.body_param_name',
  'resources.*.methods.*.paginated',
  'resources.*.methods.*.path',
  'resources.*.methods.*.client_event_schema_uri',
  'resources.*.methods.*.server_event_schema_uri',
  'resources.*.methods.*.query_params_schema_uri',
  'resources.*.methods.*.description',
  'resources.*.methods.*.summary',
  'settings.require_websocket_dependencies',
  'settings.license',
  'settings.license.name',
  'settings.license.contents',
  'settings.license.extension',
  'settings.file_header',
  'resources.*.methods.*.skip_test_reason',
  'resources.*.methods.*.docs.response_property',
  'settings.disable_mock_tests',
  'settings.disable_tests',
  'settings.mock_server',
  'organization.upload_spec',
  'streaming',
  'streaming.on_event',
  'streaming.on_event[].kind',
  'streaming.on_event[].handle',
  'streaming.on_event[].event_type',
  'streaming.on_event[].data_starts_with',
  'streaming.on_event[].error_property',
  'resources.*.methods.*.streaming',
  'resources.*.methods.*.streaming.type',
  'resources.*.methods.*.streaming.param_discriminator',
  'resources.*.methods.*.streaming.params_type_name',
  'resources.*.methods.*.streaming.stream_event_model',
  'resources.*.methods.*.streaming.skip',
  'resources.*.methods.*.event_types',
  'resources.*.methods.*.webhook_key_opt',
  'resources.*.methods.*.webhook_key_opt.name',
  'resources.*.methods.*.webhook_key_opt.encoding',
  'resources.*.methods.*.discriminator',
  'pagination',
  'pagination[].name',
  'pagination[].type',
  'pagination[].description',
  'pagination[].request',
  'pagination[].response',
  'pagination[].param_location',
  'pagination[].continue_on_empty_items',
  'settings.positional_params',
  'settings.unwrap_response_fields',
  'settings.unwrap_multiproperty_response_fields',
  'unspecified_endpoints',
  'unspecified_endpoints[]',
  'security',
  'security[]',
  'security_schemes.*',
  'security_schemes.*.type',
  'security_schemes.*.description',
  'security_schemes.*.scheme',
  'security_schemes.*.bearerFormat',
  'security_schemes.*.in',
  'security_schemes.*.name',
  'security_schemes.*.flows',
  'security_schemes.*.flows.*.authorizationUrl',
  'security_schemes.*.flows.*.tokenUrl',
  'security_schemes.*.flows.*.refreshUrl',
  'security_schemes.*.flows.*.scopes',
  'security_schemes.*.x-stainless-auth.scheme_keyword',
  'security_schemes.*.x-stainless-auth.disable_base64',
  'resources.$client',
  'resources.*.subresources',
  'resources.*.description',
  'resources.*.custom',
  'resources.*.document',
  'resources.*.skip',
  'resources.*.only',
  'resources.*.deprecated',
  'readme.example_requests.default.type',
  'readme.example_requests.default.endpoint',
  'readme.example_requests.default.params',
  'readme.example_requests.default.assign_to',
  'readme.example_requests.default.response_property',
  'readme.example_requests.headline.type',
  'readme.example_requests.headline.endpoint',
  'readme.example_requests.headline.params',
  'readme.example_requests.headline.assign_to',
  'readme.example_requests.headline.response_property',
  'readme.example_requests.errors.type',
  'readme.example_requests.errors.endpoint',
  'readme.example_requests.errors.params',
  'readme.example_requests.errors.assign_to',
  'readme.example_requests.errors.example_properties',
  'readme.example_requests.pagination.type',
  'readme.example_requests.pagination.endpoint',
  'readme.example_requests.pagination.params',
  'readme.example_requests.pagination.assign_to',
  'readme.example_requests.streaming.assign_to',
  'readme.example_requests.retries.type',
  'readme.example_requests.retries.endpoint',
  'readme.example_requests.retries.params',
  'readme.example_requests.timeouts.type',
  'readme.example_requests.timeouts.endpoint',
  'readme.example_requests.timeouts.params',
  'readme.example_requests.raw_response.type',
  'readme.example_requests.raw_response.endpoint',
  'readme.example_requests.raw_response.params',
  'readme.example_requests.default_headers.type',
  'readme.example_requests.default_headers.endpoint',
  'readme.example_requests.default_headers.params',
  'readme.example_requests.nested_params.type',
  'readme.example_requests.nested_params.endpoint',
  'readme.example_requests.nested_params.params',
  'readme.example_requests.http_agent.type',
  'readme.example_requests.http_agent.endpoint',
  'readme.example_requests.http_agent.params',
  'readme.example_requests.streaming.type',
  'readme.example_requests.streaming.endpoint',
  'readme.example_requests.streaming.params',
  'readme.example_requests.file_uploads.type',
  'readme.example_requests.file_uploads.endpoint',
  'readme.example_requests.file_uploads.params',
  'readme.example_requests.file_uploads.file_param',
  'readme.example_requests.file_uploads.file_path',
  'readme.example_requests.python.raw_streaming_response.type',
  'readme.example_requests.python.raw_streaming_response.endpoint',
  'readme.example_requests.python.raw_streaming_response.params',
  'readme.example_requests.python.raw_streaming_response.assign_to',
  'readme.example_requests.python.raw_streaming_response.response_property',
  'targets.typescript.readme_title',
  'targets.python.readme_title',
  'targets.go.readme_title',
  'targets.typescript.screencast',
  'readme.include_stainless_attribution',
  'client_settings.default_client_example_name',
  'targets.typescript.package_name',
  ...pythonHonouredKeys,
  ...cliHonouredKeys,
  'targets.node',
  'targets.node.package_name',
  'edition',
  'targets.*.edition',
  'targets.*.skip',
  'targets.*.production_repo',
  'targets.*.keep_files',
  'targets.*.publish.release.branch',
  'targets.*.publish.release.prerelease',
  'targets.*.publish.github.release_assets',
  'targets.*.publish.github.release_assets[].name',
  'targets.*.publish.github.release_assets[].path',
  'settings.per_endpoint_security',
  'settings.normalizer',
  'prefer_title_over_refnames',
  'settings.prefer_title_over_refnames',
  ...typescriptOptionHonouredKeys,
  'targets.node.options.browser.state',
  'targets.go.package_name',
  'targets.go.module_path',
  'targets.go.options.go_module_path_override',
  'targets.go.options.go_language_version',
  'targets.go.options.enable_v2',
  'targets.go.options.escape_html_in_json',
  'targets.go.options.client_name',
  'targets.typescript.options.enable_treeshaking',
  'targets.node.options.enable_treeshaking',
  'targets.typescript.publish.npm',
  'targets.typescript.publish.npm.auth_method',
  'targets.typescript.publish.npm.release_environment',
  'targets.node.publish.npm',
  'targets.typescript.publish.jsr',
  'targets.typescript.publish.jsr.package_name',
  'targets.typescript.publish.jsr.use_access_token',
  'targets.typescript.publish.jsr.release_environment',
  'targets.node.publish.jsr',
  'targets.python.publish.pypi',
  'targets.python.publish.pypi.auth_method',
  'targets.python.publish.pypi.package_name',
  'targets.python.publish.pypi.release_environment',
  'diagnostics',
  'diagnostics.ignored',
  'diagnostics.ignored.*',
  'diagnostics.ignored.*[].reason',
  'diagnostics.ignored.*[].location',
  'diagnostics.ignored.*[].target',
  'targets.openapi',
  'targets.openapi.options.files.*',
  'targets.openapi.options.files.*.with',
  'openapi.transforms',
  'openapi.transforms[].command',
  'openapi.transforms[].reason',
  'openapi.transforms[].args',
  'openapi.transforms[].args.target',
  'openapi.transforms[].args.target[].matches_schema',
  'openapi.transforms[].args.target[].ignore',
  'openapi.transforms[].args.value',
  'openapi.transforms[].args.template',
  'openapi.transforms[].args.keys',
  'openapi.transforms[].args.from',
  'openapi.transforms[].args.to',
  'openapi.transformations',
  'openapi.transformations[].command',
  'openapi.transformations[].reason',
  'openapi.transformations[].args',
  'openapi.transformations[].args.target',
  'openapi.transformations[].args.target[].matches_schema',
  'openapi.transformations[].args.target[].ignore',
  'openapi.transformations[].args.value',
  'openapi.transformations[].args.template',
  'openapi.transformations[].args.keys',
  'openapi.transformations[].args.from',
  'openapi.transformations[].args.to',
];

/**
 * Every config key stainlex honours: the Stainless keys above, plus the honoured keys of each feature's
 * stainlex key set (design section 2.6).
 */
export const honouredKeys: readonly string[] = [...stainlessHonouredKeys, ...stainlexHonouredKeys];
