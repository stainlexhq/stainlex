---
id: F6
title: Resources and methods
status: built
area: core
phase: 1
depends_on: [F1, F2, F4, F7]
stainless_keys: [resources, "resources.$client", "resources.*.methods", "resources.*.subresources", "resources.*.description", "resources.*.custom", "resources.*.skip", "resources.*.only", "resources.*.deprecated", "resources.*.methods.*.type", "resources.*.methods.*.endpoint", "resources.*.methods.*.positional_params", "resources.*.methods.*.unwrap_response", "resources.*.methods.*.body_param_name", "resources.*.methods.*.skip", "resources.*.methods.*.only", "resources.*.methods.*.deprecated", "resources.*.methods.*.to", unspecified_endpoints, settings.unwrap_response_fields, settings.unwrap_multiproperty_response_fields, settings.positional_params, "unspecified_endpoints[]", "resources.*", "resources.*.standalone_api", "resources.*.methods.*", x-stainless-method, x-stainless-method.path, x-stainless-method.deprecated, x-stainless-deprecation-message, x-stainless-soft-required]
---

# F6 — Resources and methods

**Area: core · Phase 1 · Stainless parity: full · Unlimited endpoints, free in stainlex (P10)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature builds the **shape of the SDK**: which **resources** exist (`client.accounts`,
`client.accounts.cards`), which **methods** each resource has, and how each method binds to one spec
endpoint. Its output is the resource tree of the SDK model, which every target writer renders in its own idiom.
Method *types* other than `http` are specified by their own features:
- `websocket` in [F14](f14-streaming-and-websockets.md)
- `webhook_unwrap` in [F17](f17-webhooks.md)

**Must do**
- **Resource tree.** `resources` maps a snake_case name to a resource with:
  - `methods`
  - `models` (owned by [F7](f07-models-and-naming.md))
  - `subresources`, nested to any depth
  - `description`, the resource's docstring
- **Reserved resources:**
  - `$client` holds methods that sit directly on the client, such as `client.health()`.
  - `$shared` holds only models. A method under `$shared` is `Resource/SharedHasMethod` (Error).
  - A resource key a reserved resource can never apply (`$client`: `subresources`, `description`,
    `custom`, `deprecated`, `standalone_api`, `use_namespace_in_type_names`; `$shared`:
    `subresources`, `description`, `custom`, `skip`, `only`, `deprecated`) is ignored with the
    stainlex-only `Config/KeyNotApplicable` (Error, [D49](../06-decisions/decision-log-phase-1.md)).
    Which keys Stainless ignores there is UNCONFIRMED (D38).
- **Method declaration.**
  - A method is either the shorthand string `"<verb> <path>"` or an object.
  - `type` defaults to `http`. The other types are `websocket`, `webhook_unwrap` and `alias`.
  - An `http` method needs `endpoint`: a lowercase verb, a space, then a path beginning `/`. Its `to`
    can never apply and is `Config/KeyNotApplicable` (Error, D49).
  - Method names must be unique within their resource. Clashes are `Method/NameNotValid` (Error).
  - Target writers may map conventional names idiomatically. Stainless's Go output, for example, renders
    `create`/`retrieve` as `New`/`Get`. That mapping belongs to the target page, not to the SDK model.
- **Alias methods.**
  - `type: alias` with `to` points at another `http` method in the same resource.
  - The alias exists so that a renamed method keeps its old name working.
  - An alias pointing at a non-HTTP method, or at a method in another resource, is
    `Method/AliasTargetInvalid` (Error).
  - An alias's own `endpoint` can never apply, because an alias binds through `to`, so it is
    `Config/KeyNotApplicable` (Error, D49). Its `positional_params`, `unwrap_response` and
    `body_param_name` are not honoured on an alias yet (`Config/NotYetHonoured`, Error), so the alias
    calls its target with the target's own. Whether Stainless lets an alias override them is
    UNCONFIRMED (D38).
- **Endpoint accounting.** Every spec operation ends in exactly one of three states:
  - **Configured.** It is bound to one method, either in config or through `x-stainless-method`
    ([F8](f08-openapi-extensions.md)).
  - **Deliberately excluded.** It is listed in `unspecified_endpoints`, which raises
    `Endpoint/IsIgnored` (Note).
  - **Not configured.** It is neither of the above, which raises `Endpoint/NotConfigured` (Note) and
    generates no code.

  Further rules:
  - A config endpoint that is not in the spec is `Endpoint/NotFound` (Error).
  - An endpoint that is both configured and listed in `unspecified_endpoints` is
    `Endpoint/BothSpecifiedAndUnspecified` (Error).
  - The configured count is written to `.stats.yml` as `configured_endpoints`.
- **Positional parameters.**
  - By default, the last path parameter is positional and every other parameter goes in the params
    object.
  - `positional_params` replaces the default with an ordered list of names. An unknown name is
    `Parameter/NotFound` (Warning).
  - `settings.positional_params: false`, the only valid value, disables positional parameters
    SDK-wide.
- **Response envelope unwrapping.**
  - `settings.unwrap_response_fields` (e.g. `["data"]`) lists envelope properties to unwrap
    automatically.
  - `settings.unwrap_multiproperty_response_fields: true` also unwraps envelopes that have other
    top-level properties.
  - Per method, `unwrap_response` names the property to unwrap, or `false` turns unwrapping off.
  - Envelope failures are diagnosed, not guessed:
    - `Method/MissingEnvelopeUnwrap` (Warning)
    - `Method/AmbiguousEnvelopeUnwrap` (Warning)
    - `Response/TypeNotObjectForEnvelope` (Error)
- **Body parameter name.**
  - When the request body is not an object (an array, for example), `body_param_name` names the
    argument.
  - Without it, a fallback name is used and `Method/BodyRootParamUnnamed` (Note) is raised.
- **Per-language inclusion.**
  - `skip` is `true` or a list of languages. `only` is a list of languages. Both work on resources and on
    methods.
  - Language values are `node`, `typescript`, `python`, `go`, `java`, `kotlin`, `ruby`, `terraform`,
    `cli`, `php`, `csharp`, `sql`, `http` and `openapi`.
  - If both are set, `skip` wins and `Unsupported/SkipAndOnly` (Warning) is raised. The documented rule
    names no scope, so stainlex applies this one rule to every placement: resources, methods, models, and
    the properties and union variants a schema's `x-stainless-skip`, `x-stainless-model-skip` and
    `x-stainless-model-only` exclude ([F7](f07-models-and-naming.md); D47, M1b task 35). A resource's
    exclusions pass down to its methods and sub-resources.
- **Deprecation and docs.**
  - `deprecated` is a message string, or a per-language map with a `default`. Each target writer marks the
    method or resource deprecated in its idiom. A method is also deprecated by its operation's
    `deprecated: true`, with `x-stainless-deprecation-message`; the config wins (M1b task 34, F8).
    The `@deprecated` form TypeScript writes on a method is UNCONFIRMED: only a property's is observed
    ([TypeScript output observed](../03-stainless-reference/typescript-output-observed.md)).
  - `document: false` suppresses the method's snippet docs.
- **`custom: true` on a resource** hands that resource to custom code. The generator emits no
  implementation for it. Stainless's exact semantics are UNCONFIRMED, so stainlex treats the resource's
  files as `keep_files` ([F37](f37-custom-code-preservation.md)) until the semantics are verified.
- **No endpoint limit.** Stainless's free tier capped a project at 25 endpoints. Stainlex has no cap
  (P10, [D6](../06-decisions/decision-log.md)).
- **No silent drops in a bound endpoint** ([P1](../01-principles/principles.md), M1 design §3C and §7 item P12). A
  parameter, request body or response written as a local `$ref` is read as the node it points at,
  wherever in the spec that is: a component, a node under `paths`, or one the loader resolved from
  another file. A `$ref` that points at nothing is `OAS/ReferenceNotFound`, and a loop is
  `Schema/DirectlyReferencesSelf` or `Schema/RecursiveMustBeModel`; the part is left out after the
  finding, so nothing reaches a writer unresolved. A parameter with no `in`, or one other than `path`, `query`, `header` or `cookie`, is
  `Parameter/InvalidLocation`; one with no `name` is `Parameter/MissingName`. Both are Warnings, and
  the parameter is ignored. One written with `content` takes its media type's schema. One with no
  schema, its own or under `content`, is `Parameter/MissingSchema` (Warning) and typed `string`. A `requestBody` with no `content`, or an empty one, is `Method/RequestBodyWithoutContent`
  (Error). An operation whose only response is `default` is `Response/OnlyDefaultResponse` (Error,
  UNCONFIRMED, D38). A JSON success response with no schema is typed `unknown`, with
  `Schema/TypeMissing` (Warning). A body is JSON when its media type's essence is `application/json`
  or ends in `+json`, ignoring case and parameters.

**Stainless behaviour honoured**
- Every key above, with its type and default, comes from S3.
- The `$client`/`$shared` rules, naming guidance and the Go `New`/`Get` mapping come from S15. Aliases
  for endpoint migration come from S18. The diagnostics come from S9.
- `Endpoint/NotSpecified` (Error) also exists in S9 with a description that overlaps `Endpoint/IsIgnored`.
  Which one Stainless raised for a `unspecified_endpoints` entry is UNCONFIRMED. Stainlex raises
  `IsIgnored` and reserves `NotSpecified`.
- Unstable endpoints were handled by convention (a `beta` resource, a separate SDK, or raw requests), not
  by a key (S8).
- Reference: [config reference](../03-stainless-reference/config-reference.md).

**Out of scope**
- Models and naming, which is [F7](f07-models-and-naming.md).
- Pagination (`paginated`, [F13](f13-pagination.md)), streaming (`streaming`, [F14](f14-streaming-and-websockets.md))
  and `default_request_options` ([F12](f12-retries-timeouts-idempotency.md)).
- `skip_test_reason`, which is [F35](f35-tests-and-mock-server.md).
- `docs.response_property`, which is [F34](f34-readme-and-repo-scaffolding.md).
- `mcp`, `cli` and `terraform`, which are [F31](f31-mcp-server.md), [F30](f30-cli-target.md) and
  [F29](f29-terraform.md).

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S15: https://www.stainless.com/docs/sdks/configure/, retrieved 2026-10-28.
- S18: https://www.stainless.com/docs/sdks/configure/migrate-endpoints/, retrieved 2026-10-28.
- S8: https://www.stainless.com/docs/sdks/configure/unstable-or-undocumented-endpoints/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.

**Acceptance**
1. `accounts: {methods: {retrieve: "get /accounts/{id}"}}` produces `client.accounts.retrieve(id)` with
   `id` positional.
2. A spec with 40 operations, 30 configured and 5 listed in `unspecified_endpoints`, reports 5
   `Endpoint/NotConfigured` Notes, 5 `Endpoint/IsIgnored` Notes, and `configured_endpoints: 30`.
3. `create: {type: alias, to: create_v2}` makes `create` and `create_v2` call the same endpoint, with the
   same parameter and return types.
4. `skip: [go]` on a method removes it from the Go SDK only, and the build stays clean.
5. With `settings.unwrap_response_fields: [data]`, `GET /accounts/{id}` returning `{data: Account}`
   returns an `Account`.

**M1a status** (2026-11-01, `in-progress`, ruling M46). M1a tasks 18 and 19 built the resource tree,
aliases, per-language inclusion, positional parameters, envelope unwrapping, body parameter naming,
soft-required parameters and endpoint accounting, with all five acceptance criteria. Task 20 built
`x-stainless-method` binding with [F8](f08-openapi-extensions.md): an annotated operation is bound
after its resource's configured methods and counts as configured. Still to build:
- `custom: true` handled as `keep_files`, with [F37](f37-custom-code-preservation.md).

**M1b status** (2026-11-04, tasks 37 and 40). The TypeScript signature of a method with several path
parameters is built: only the last path parameter is positional (as before) and the others are
fields of the params object, as the reference SDK writes `versions.retrieve(version, params)`.
Task 40 builds `positional_params` on a query or body parameter, which becomes an argument sent in
the query or the body, and the body parameter: a body sent whole is always one positional argument,
named by `body_param_name` or `body`, after the listed ones (UNCONFIRMED, D38, ruling M48; see
[F19](f19-serialisation-and-presence.md)). A parameter renamed by `x-stainless-param` keeps its new
name as its argument or params field ([F8](f08-openapi-extensions.md), erratum 40-R1). A `DELETE`
whose JSON success response has no schema returns nothing (`APIPromise<void>`) and sends an `Accept`
of any media type (erratum 40-R2, evidence CF); every other verb keeps `unknown` with
`Schema/TypeMissing` (UNCONFIRMED).

**M1b status** (2026-11-04, task 48, `in-progress`, ruling M74). All five acceptance criteria pass as
`f6-acceptance-N` tests, and every method the acme M1 fixture's `stainless.yml` binds is written in
TypeScript (`test/e2e/m1b-real-apis.e2e.spec.ts`). What holds F6 at `in-progress`, with its owner:
- `custom: true` handled as `keep_files`: [F37](f37-custom-code-preservation.md), phase 2. The
  TypeScript writer refuses a custom resource until then (`customResource`, owner F37 (phase 2));
- a parameter's own OpenAPI `deprecated` was not read: read since M2c task 115 (2026-11-08, below);
- the response-kind check for a followed `$ref` is a heuristic (task 41): F6, M2 ([pending work](../05-roadmap/pending-work.md) §2).

**2026-11-10 (M3 task 234): the followed-`$ref` response-kind heuristic is ratified.** The guard
(`openApiResponseObjectSchema`) accepts a node with `content` or `description` and none of `type`,
`properties`, `items`, `allOf`, `oneOf`, `anyOf`. Tests in `reference-resolver.service.spec.ts` pin it: a
real Response is followed, a schema with a structural key is refused, and a schema holding only a
`description` with `enum` is accepted, a known false positive that must flip if the guard is tightened.
The OpenAPI 3.1 Response Object it rests on is **UNCONFIRMED**: it is not in this wiki's sources. The
heuristic is kept; the false positive stays listed in [pending work](../05-roadmap/pending-work.md) §2.

**2026-11-06 (D5, T14): a request body on a GET or HEAD.** A `requestBody` on a `GET` or `HEAD` operation
is ignored: the method is kept, and the body is neither in its signature, nor sent, nor tested
(`fetch` refuses to send one). It raises the Warning `Method/RequestBodyNotSupported` at the operation.
That is Stainless's own catalogued code for a GET with a request body, so no stainlex-only code is
added (user ruling, 2026-11-06), and a migrating user's `diagnostics.ignored` entry for it keeps
working. The mock spec drops the same
bodies ([F35](f35-tests-and-mock-server.md)). Whether Stainless also drops the body, and how it treats a
`HEAD`, is UNCONFIRMED.

**2026-11-06 (M2a task 9; D73, D82): a parameter's schema and a request body's schema.** A path,
query, header or cookie parameter now carries its own schema's `x-stainless-skip` (and model skip and
only) and its deprecation, and those of the undeclared component it `$ref`s; TypeScript leaves an
excluded parameter out of the params type and tags a deprecated one. A path parameter is never left out
of TypeScript or tagged, positional or not: the model carries neither its typescript skip nor its
deprecation, and both stay `Config/NotYetHonoured` (fix round 1). A request body's own schema's
skip is united into each body field, or into the whole-body parameter (F-5, UNCONFIRMED).

**2026-11-08 (M2c task 115, status note): a parameter's own `deprecated`.** A query, header or cookie
parameter's Parameter Object `deprecated: true` is now read into `IParameterModel.deprecation`, with the
message from its `x-stainless-deprecation-message` (empty when it has none), ahead of its schema's
deprecation, which still applies when the Parameter Object has none and follows an undeclared `$ref` as
before. A message with no `deprecated: true` is `Schema/DeprecationMessageWithoutDeprecation` and ignored.
A path parameter's stays unread (the rule above). The TypeScript writer has no separate rule for it: it
tags the params field `@deprecated <message>` exactly as it does for a schema's deprecation. Stainless's
own form for a deprecated parameter is UNCONFIRMED (D38), so no per-target or positional form is added.

---

**Depends on:** [F1](f01-openapi-ingestion.md), [F2](f02-config-file.md), [F4](f04-diagnostics.md),
[F7](f07-models-and-naming.md)
**Applies:** [P1, P2, P6, P10](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 5 pass (`f6-acceptance-1` to `-5`). The followed-`$ref` response-kind heuristic is ratified (task 234, above); the renamed positional path field is tested through `renderPath` (commit `8035f7c5`); `custom: true` belongs to [F37](f37-custom-code-preservation.md) (phase 2) and does not hold F6 (ruling M74).

**2026-11-10 (M5c task 490, evidence triage).** Rule: [provenance appendix](../07-implementation/phase-2-plan-v1.md) (banner before any generator switch; a line in a generated file from a bot codegen commit; identical across independent SDKs). "Phase 3" means owner "phase 3, re-check on new evidence". Pins and citations: [M5 TypeScript pool](../07-implementation/phase-2/m5-typescript-pool-v1.md). 
- Row 25 (a parameter's own `x-stainless-skip`, reported `Config/NotYetHonoured`): **phase 3.** The docs name the key, but no generated output paired with a spec shows a skipped parameter. The warning stays.
