---
id: F10
title: Client options and environments
status: built
area: runtime
phase: 1
depends_on: [F2, F6]
stainless_keys: [environments, client_settings, client_settings.opts, "client_settings.opts.*.type", "client_settings.opts.*.description", "client_settings.opts.*.example", "client_settings.opts.*.default", "client_settings.opts.*.nullable", "client_settings.opts.*.read_env", "client_settings.opts.*.server_variable", "client_settings.opts.*.send_in_header", "client_settings.opts.*.send_as_query_param", "client_settings.opts.*.send_as_body_param", "client_settings.opts.*.send_as_path_param", client_settings.default_client_name, client_settings.default_env_prefix, client_settings.default_headers, "resources.*.default_request_options.headers", organization.name, "environments.*"]
---

# F10 — Client options and environments

**Area: runtime · Phase 1 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature defines the generated client's constructor and three things it controls:
- **client options** (`client_settings.opts`), named constructor arguments that can read environment
  variables and are sent on requests;
- **environments**, the named base URLs;
- **default headers**.

Every other runtime feature reads its settings from the client this feature builds.

**Must do**
- Generate one client class, named `client_settings.default_client_name`, which defaults to
  `organization.name`.
- Generate an async variant where the language has one ([F18](f18-escape-hatches.md)).
- Generate one constructor argument per `opts` entry, typed by `type` (`boolean`, `number`, `string` or
  `integer`) and documented by `description`.
- Use `example` in generated tests and snippets.
- Use `client_settings.default_client_example_name` (default `client`) as the variable name in every
  snippet.
- Generate the environments as a language-native enumeration plus a base-URL override.

**Target contract** (identical in every SDK; tested by the [conformance suite (F20)](f20-target-contract.md))
1. **Option resolution.** Each option resolves from the explicit constructor argument, then the
   environment variable named in `read_env`, then `default`.
2. **Required options.**
   - A required option with no resolved value fails at construction, with a client-side error naming the
     argument and its environment variable. It never fails later, at request time.
   - Stainless's guide treats `nullable: false` as required. The config reference's wording is ambiguous,
     so the exact rule is UNCONFIRMED.
3. **Base URL resolution.**
   - The order is: explicit base-URL argument, then `<PREFIX>_BASE_URL`, then the explicitly chosen
     environment, then the **first** entry of `environments`.
   - `<PREFIX>` is `client_settings.default_env_prefix`. It defaults to the organization name, converted
     to upper snake case.
4. **Ambiguous URL.** If the caller sets an environment *and* a base URL is present, whether by argument
   or by `<PREFIX>_BASE_URL`, construction fails with an error saying the two conflict. The caller can
   explicitly clear the base URL to use the environment.
5. **Server variables.**
   - An option with `server_variable: <var>` fills `{var}` in the chosen environment URL. The value is
     percent-encoded.
   - An unfilled variable fails at construction.
   - An invalid URL template is `Environment/InvalidURL` (Error) at generation time.
6. **Option transport.** An option's resolved value is sent on every request as:
   - the named header (`send_in_header`);
   - a query parameter (`send_as_query_param`);
   - a JSON body property (`send_as_body_param`);
   - a path parameter (`send_as_path_param`).

   A per-request value of the same name overrides it.
7. **Default headers.**
   - `client_settings.default_headers` are sent on every request.
   - Resource-level `default_request_options.headers` are sent on that resource's methods.
   - A per-request header overrides both. A per-request *removal* (TS `null`, Python `Omit`, Go
     `WithHeaderDel`) removes the header entirely.
   - Merge precedence: client defaults, then resource defaults, then auth ([F11](f11-authentication.md)),
     then platform headers ([F18](f18-escape-hatches.md)), then per-request.
   - **Amended 2026-11-07 (D67, M2a task 26):** the order is Anthropic's. See the task 26 note under
     "Stainless behaviour honoured".
8. **Copy with options.**
   - The client offers a copy with overridden options, so the original is never mutated.
   - Setting an environment on the copy clears an inherited base URL.
9. **Construction is pure.** It never performs network I/O. Auth token fetching is lazy
   ([F11](f11-authentication.md)).

**Per-language surface**
- **TypeScript:** `new Acme({ apiKey, environment: 'sandbox', baseURL, defaultHeaders, defaultQuery })`;
  `client.withOptions({...})`.
- **Python:** `Acme(api_key=..., environment="sandbox", base_url=..., default_headers=..., default_query=...)`;
  `client.with_options(...)`.
  - The httpx pool is set by `client_settings.python.default_http_limits`, which is owned by
    [F22](f22-python.md). The defaults are 100 connections and 20 keep-alive.
- **Go:** `acme.NewClient(option.WithAPIKey(...), option.WithEnvironmentSandbox(), option.WithBaseURL(...),
  option.WithHeader(...))`.

**Stainless behaviour honoured**
- `environments` is a name → URL map, and the first entry is the default. Raw 02 marked this
  UNCONFIRMED; S3 settles it.
- The option sub-keys, `server_variable`, `default_env_prefix`, `default_client_name` and
  `default_client_example_name`, with their defaults, come from S2 and S3.
- The Ambiguous URL error and `withOptions` clearing the base URL come from lithic-node (S24).
  `defaultHeaders`/`defaultQuery` and their removal semantics come from openai-node (S23). This resolves
  raw 02's UNCONFIRMED item.
- The Python pool defaults come from S22. `Environment/InvalidURL` and `Environment/ProtocolRelativeURL`
  come from S9.
- **UNCONFIRMED:** `client_settings.response_headers` is a string map with no documented purpose (S3).
  Stainlex parses it and raises a Warning that it is not yet honoured (P1) until its meaning is
  established.
- **Note, 2026-11-07 (M2a task 24, ruling OD-14).** These three are stainlex's own and UNCONFIRMED
  against Stainless:
  - A `number`, `integer` or `boolean` option with `read_env` is refused for TypeScript as the
    unwritable shape `nonStringEnvironmentOption` (owner F10, M2). An environment variable is a
    string, and no source says how Stainless converts it.
  - An option `default` or `example` that is not a value of the option's `type` is refused with
    `Config/NotYetHonoured` (Error) at that key. Examples are an object, `v3` on an `integer`, or
    `.nan` on a `number`. The config reference types both keys as any value.
  - An explicit `default_env_prefix` is cased like the organization name: each run of
    non-alphanumeric characters becomes `_`, then the result is upper-cased. Whether Stainless
    re-cases an explicit prefix or uses it as written is not known.
- **Note, 2026-11-07 (M2a task 25, rulings M2-Q13, N7 and OD-21).** These are stainlex's own and
  UNCONFIRMED against Stainless:
  - A config with no `environments` builds. The SDK has no `environment` option, and `baseURL` or
    `<PREFIX>_BASE_URL` is required: construction throws `<Client>Error` without either. The spec's
    `servers[0]` is not used (D79).
  - An environment URL with a `{var}` that no option's `server_variable` fills is
    `Environment/InvalidURL` (Error), because the template can never be filled (D82). A URL is also
    checked by replacing each `{var}` with `x` and parsing it. A URL starting `//` is only
    `Environment/ProtocolRelativeURL` (Note) in the SDK model, and the environment is kept there.
  - The TypeScript writer refuses a protocol-relative environment as the unwritable shape
    `protocolRelativeEnvironment` (owner F10, M2), at `environments.<name>` (ruling OD-21). No
    request URL can be built from `//host` without a base, and no source says which base or scheme
    Stainless uses, so the URL is never rewritten.
  - Open items, both silent today: an option whose `server_variable` names a `{var}` that no
    environment URL contains (or that is set when there are no environments), and two options that
    name the same `{var}`, where the first fills it. A typo on either side still leaves a `{var}`
    unfilled, which is the Error above.
  - A server variable is filled only when no base URL is given, and only when the chosen
    environment's URL contains it.
  - `withOptions` (TypeScript) carries the base URL to the copy only when it was given by argument
    or `<PREFIX>_BASE_URL`, and the override names no environment. Otherwise it passes
    `baseURL: null`, so the copy resolves its own environment URL, with its own server variables,
    and does not read `<PREFIX>_BASE_URL` again (contract 8). AN 0.85.0 carries `baseURL`
    unconditionally, because Anthropic has no environments
    ([AN-M2a row 22](../03-stainless-reference/typescript-output-observed.md)).
  - A `baseURL` that the `withOptions` override gives wins over the environment the original was
    built with: the copy does not inherit that environment, so it does not throw Ambiguous URL
    (ruling OD-21). An override of `baseURL: null` keeps the inherited environment.
- **Note, 2026-11-07 (M2a task 26, rulings D67 and N6).** Contract 7's merge order is amended to the
  reference SDK's (D67; [AN-M2a row 3](../03-stainless-reference/typescript-output-observed.md)). Later
  wins:
  1. the idempotency header (F12, task 29);
  2. the client's own group: `Accept`, the platform headers (F18, task 32), then
     `client_settings.default_headers` in config order, then each `send_in_header` option (a later
     one of the same name replaces an earlier one; see fix round 1 below);
  3. the credentials (F11);
  4. the caller's `defaultHeaders` option;
  5. the body's headers;
  6. the per-request headers.

  These are stainlex's own and UNCONFIRMED against Stainless:
  - Resource `default_request_options.headers` go after the client defaults (D67; written by task 27).
  - The four option transports (ruling N6, D82). TypeScript writes them as follows:
    - a header option is an entry of the client's own group;
    - a query option is a member of `defaultQuery()`, before the `defaultQuery` option, which the
      call's query overrides (a call's `undefined` removes it);
    - a body option is the first property of every JSON-object body, so the call's own value wins. A
      body sent whole is not joined, because it need not be an object;
    - a path option makes the path parameter optional in the signature and the params type. The call's
      value wins, and with neither the method throws `<Client>Error` before anything is sent.
  - An option that resolves to `null` sends nothing, in every place.
  - A second `send_*` key on one option is `Config/NotYetHonoured` (Error) at that key. The first, in
    source order, is the transport.
  - A `default_headers` value that is not a string is `Config/NotYetHonoured` (Error) at its key, and
    is not sent. The reference describes the key as a string map. This includes a `null` value
    (`X-A:` or `X-A: null`), which Stainless might read as a removal.
- **Note, 2026-11-07 (M2a task 26, fix round 1).** These are stainlex's own and UNCONFIRMED against
  Stainless. They correct the note above where it differs:
  - Within the client's own group, a header named again (matched case-insensitively) replaces the
    earlier entry, so one key is never written twice. A `default_headers` entry can replace `Accept`,
    and a `send_in_header` option can replace a `default_headers` entry of the same name. An option
    that resolves to `null` then sends nothing under that name, not the config's value.
  - A second option that sends a value under the same name at the same location (a header name
    compared case-insensitively) is `Config/NotYetHonoured` (Error) at its `send_*` key, and sends
    nothing.
  - A body option is written as a spread of its own, `{ ...{ tenant: … }, ...body }`, so the call's
    value and a constant the SDK fills in both replace it. The body property stays as the spec types
    it: whether Stainless makes a required body property optional when an option fills it, as it does
    for a path parameter here, is unknown, and it is not built.
  - A path option whose `type` cannot be assigned to the path parameter's type (an `integer` option
    for a `string` parameter, or any option for an enum) is refused for TypeScript as the unwritable
    shape `pathTransportTypeMismatch` (owner F10, M2), at its `send_as_path_param`.
  - A `send_as_path_param` that names no path parameter of any method is `Config/NotYetHonoured`
    (Warning) at that key, because it would never be sent.
- **Note, 2026-11-07 (M2a task 27, resource default headers; ruling OD-29).** Stainlex's own forms,
  UNCONFIRMED against Stainless:
  - A resource's `default_request_options.headers` are sent on its methods and on every
    sub-resource's. A sub-resource that names a header again (matched case-insensitively) replaces the
    ancestor's value, so the nearest resource wins. Two spellings of one header on one resource are
    one header, the later winning, as in the client group (OD-24). The SDK model holds the resolved
    set per resource (`IResourceModel.defaultHeaders`).
  - TypeScript writes them first in the method's own headers object,
    `headers: buildHeaders([{ 'X-Cards': "1", … }, options?.headers])`. The method's `Content-Type`,
    `Accept` and header constants follow, and a resource header of the same name is left out, so the
    method's own value wins and no key is written twice. A header parameter the caller sets follows as
    a spread, so it wins when given.
  - Because that object is the method's group, it reaches the request in the per-request slot of the
    D67 order. The resource's headers therefore beat the client's own group (`Accept` and
    `default_headers`), the credentials (auth), the `defaultHeaders` client option and the body
    headers. So a resource `Authorization` replaces the F11 credential, and a resource `Content-Type`
    replaces a plain-JSON body's `application/json`. Only the caller's per-request `options.headers`
    beat them, and a per-request `null` removes one. Contract 7's original order put resource defaults
    before auth; which one Stainless writes is unknown. OD-29 keeps the pinned form until Stainless
    evidence says otherwise, and records the alternatives (resource headers before auth, or refusing a
    resource header that names `Authorization` or a security-scheme header).
  - A header value that is not a string is `Config/NotYetHonoured` (Error) at its key and is not sent,
    as for `default_headers`.
  - Under `$client`, `default_request_options` is `Config/NotYetHonoured` (Error), because whether its
    headers reach the client's own methods is unknown. Under `$shared`, which has no methods, it is
    `Config/KeyNotApplicable` (Error).
  - The conformance fixture `client-core` and the `client` scenarios `f10-acceptance-1-a` to
    `f10-acceptance-5`, `f10-server-variable` and `f10-resource-headers` prove acceptance 1–5, contract 4's
    server variable and the resource headers against the TypeScript target.
- **Note, 2026-11-07 (M2a task 30, carried from task 27).** A header name under
  `client_settings.default_headers` or a resource's `default_request_options.headers` must be one HTTP
  header name, an RFC 9110 §5.6.2 token (`` ^[!#$%&'*+.^_`|~0-9A-Za-z-]+$ ``), the same declaration
  that checks `client_settings.idempotency.header` (F12). A name no request could send, such as
  `X Trace`, is `Config/SchemaViolation` (Error) at that name, so the config is refused at load
  instead of writing an SDK that fails at send time. It is one finding: Ajv's `propertyNames` summary
  at the map is dropped (task 30 fix round 1). The refusal is stainlex's own; whether Stainless refuses such a name is UNCONFIRMED.
- **Note, 2026-11-07 (M2a × M2b integration fix-ups, ruling N6).** Stainlex's own forms, UNCONFIRMED
  against Stainless:
  - A body option joins every object body, not only a JSON one: a form-urlencoded body (before
    `stringifyQuery`) and a multipart body (inside `multipartFormRequestOptions`) also start with it,
    under the call's own value. The wire forms are in the [F15](f15-file-uploads.md) note of the same
    date.
  - A body sent whole as binary or text is no object, so ruling N6 covers it too: the option is not
    sent on it. That is no longer silent (P1): when any written method has such a body, each
    `send_as_body_param` raises `Config/KeyNotApplicable` (**Warning**) at that key, naming those
    endpoints (`put /raw, put /notes`). It is a Warning, not the code's usual Error, because the key
    still applies to every object body; the severity is stainlex's own and awaits confirmation
    ([F4](f04-diagnostics.md) note of the same date). A JSON body sent whole keeps N6's silent rule.
- Reference: [config reference](../03-stainless-reference/config-reference.md),
  [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md).

**Out of scope**
- How credentials are attached, which is [F11](f11-authentication.md).
- Timeouts and retries, which is [F12](f12-retries-timeouts-idempotency.md).
- Custom HTTP clients, which is [F18](f18-escape-hatches.md).
- `opts.*.required_in_tests`, which is [F35](f35-tests-and-mock-server.md).

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S2: https://www.stainless.com/docs/sdks/configure/client/, retrieved 2026-10-28.
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- S22, S23, S24: lithic-python `_constants.py`, openai-node and lithic-node `src/client.ts` on GitHub,
  retrieved 2026-10-28.

**Acceptance** (conformance scenarios, run against every SDK target)
1. With `ACME_API_KEY` set and no argument, the client sends that key. With both set, the argument wins.
2. A client built with no `apiKey` and no environment variable fails at construction, naming
   `ACME_API_KEY`.
3. With `environments: {production: …, sandbox: …}` and no choice, requests go to production. With
   `environment: sandbox`, they go to sandbox.
4. With `ACME_BASE_URL` set and `environment: sandbox` passed, construction fails with the ambiguous-URL
   error.
5. An option with `send_in_header: Acme-Version` and `default: v3` sends `Acme-Version: v3` on every
   request. A per-request removal sends no such header.

---

**Depends on:** [F2](f02-config-file.md), [F6](f06-resources-and-methods.md)
**Applies:** [P4, P6, P7](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 5 pass as the conformance scenarios `f10-acceptance-1-a` to `-5` (`packages/conformance/scenarios/client/`), in the M2b and M2c proof runs ([parity gate plan](../07-implementation/phase-1/parity-gate-plan-v1.md) §15). The option refusal kinds this page names stay refused and are phase 2 (OD-62, [pending work](../05-roadmap/pending-work.md) §2).

**2026-11-10 (M5c task 490, evidence triage).** Rule: [provenance appendix](../07-implementation/phase-2-plan-v1.md) (banner before any generator switch; a line in a generated file from a bot codegen commit; identical across independent SDKs). "Phase 3" means owner "phase 3, re-check on new evidence". Pins and citations: [M5 TypeScript pool](../07-implementation/phase-2/m5-typescript-pool-v1.md). 
- The option refusal kinds this page names (including `nonStringEnvironmentOption`): **phase 3.** No bannered SDK read shows a shape for any of them, and no spec was paired with an output.
