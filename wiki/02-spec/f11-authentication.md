---
id: F11
title: Authentication
status: built
area: runtime
phase: 1
depends_on: [F3, F10, F12]
stainless_keys: [security, security_schemes, x-stainless-auth, "security_schemes.*.x-stainless-auth.scheme_keyword", "security_schemes.*.x-stainless-auth.disable_base64", "client_settings.opts.*.auth", "client_settings.opts.*.auth.security_scheme", "client_settings.opts.*.auth.role", settings.per_endpoint_security, "security[]", "security_schemes.*", "security_schemes.*.type", "security_schemes.*.description", "security_schemes.*.scheme", "security_schemes.*.bearerFormat", "security_schemes.*.in", "security_schemes.*.name", "security_schemes.*.flows", "security_schemes.*.flows.*.authorizationUrl", "security_schemes.*.flows.*.tokenUrl", "security_schemes.*.flows.*.refreshUrl", "security_schemes.*.flows.*.scopes", x-stainless-auth.scheme_keyword, x-stainless-auth.disable_base64]
open_in_later_phase:
  - criterion: An `http` scheme's `Authorization` as a client-managed header: omit-by-null and override-by-header only
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
  - criterion: `disable_base64` on a non-basic scheme: schema only, no basic-auth SDK found
    owner: phase 4
    reason: re-check on new evidence (the M4 task 308 note, 2026-11-10)
---

# F11 — Authentication

**Area: runtime · Phase 1 · Stainless parity: full · OAuth2 client credentials free in stainlex (P10)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature attaches credentials to requests. It covers:
- bearer tokens, API keys and HTTP Basic;
- OAuth2 client credentials, where the SDK fetches and refreshes its own token;
- per-endpoint security, which sends only the credentials an operation declares.

Credentials are client options ([F10](f10-client-and-environments.md)) that are linked to a security
scheme.

**Must do**
- **Scheme sources.**
  - Read `components.securitySchemes` and the spec's `security` lists.
  - The config's `security_schemes` replaces individual schemes by name, and the config's top-level
    `security` replaces the spec's top-level list.
- **Linking options to schemes.**
  - `client_settings.opts.<opt>.auth: {security_scheme, role}` binds an option to a scheme.
  - `role` is one of `value` (the default), `username`, `password`, `client_id` or `client_secret`.
  - Basic auth needs exactly one `username` and one `password` option. OAuth2 client credentials needs
    exactly one `client_id` and one `client_secret` option.
- **Configuration diagnostics** (S9):
  - a reference to an undefined scheme is `Security/SchemeNotFound` (Error);
  - a bad role is `Security/InvalidSchemeRole` (Error);
  - an invalid scheme is `Security/SchemeNotValid` (Warning);
  - a spec with no usable root `security` is `Security/MissingConfiguration` (Note);
  - a non-nullable option that only some security alternatives need is `ClientOpt/UnnecessarilyRequired`
    (Warning).
- **OAuth2 authorization-code and implicit flows** generate nothing. The user obtains a token
  themselves and passes it as a bearer token, as in Stainless.

**Target contract** (tested by [F20](f20-target-contract.md))
1. **Bearer** (`http`, `scheme: bearer`).
   - The SDK sends `Authorization: Bearer <value>`.
   - `x-stainless-auth.scheme_keyword` replaces the word `Bearer`, e.g. with `Token`.
2. **API key** (`apiKey`). The value goes in the header or query parameter named by `name`, according
   to `in`.
   - The query placement is in the scheme schema (S3). Runtime behaviour for it was UNCONFIRMED in
     raw 02, so the conformance suite pins it.
3. **Basic** (`http`, `scheme: basic`).
   - The SDK sends `Authorization: Basic base64(username:password)`.
   - `x-stainless-auth.disable_base64: true` sends `username:password` unencoded.
   - `scheme_keyword` replaces `Basic`.
4. **Several schemes without per-endpoint security.** Every credential the user supplied is sent on
   every request. This is the Stainless default before edition `2026-01-30`.
5. **Per-endpoint security.** It is on from edition `2026-01-30` ([F3](f03-editions.md)), and
   `settings.per_endpoint_security: false` turns it off.
   - An operation's own `security` list overrides the global one.
   - The list is a set of alternatives (OR), each a set of schemes (AND). The SDK picks the **first
     alternative, in listed order**, whose credentials are all present, and sends only those.
   - An empty alternative `{}` permits an unauthenticated call.
   - If no alternative can be satisfied and `{}` is absent, the SDK raises a client-side authentication
     error before sending. The error names the options that would satisfy the operation.
   - The selection order and the pre-send error are stainlex decisions, because Stainless's behaviour
     here is UNCONFIRMED.
6. **OAuth2 client credentials** (`oauth2` with a `clientCredentials` flow).
   - **Token URL.** It comes from `flows.clientCredentials.tokenUrl`, or from the config's
     `security_schemes` override when the spec lacks it.
   - **Lazy fetch.** The token is fetched on the first request that needs it, never at construction.
   - **Caching.** The token is cached per client instance and reused until it expires. On expiry, a new
     token is fetched automatically.
   - **Refresh.** Concurrent requests share one in-flight token fetch (single-flight). Stainlex
     refreshes 30 s before the `expires_in` deadline. The skew is a stainlex choice, UNCONFIRMED in
     Stainless.
   - **Token request.**
     - It is a form-encoded `POST` with `grant_type=client_credentials`.
     - The client authenticates with HTTP Basic, per RFC 6749 §2.3.1.
     - Scopes come from the operation's security requirement.
     - The request format is UNCONFIRMED in Stainless, and the conformance fixture pins it.
   - **Failures.** Token requests follow the retry policy of [F12](f12-retries-timeouts-idempotency.md).
     When retries are exhausted, the SDK raises the normal error hierarchy
     ([F16](f16-errors.md)) for the token call.
   - **Rejected token.** A 401 on an API call made with a cached token invalidates the token, and the
     call is retried once with a fresh one. This is a stainlex decision.
7. **Redaction.** No credential value ever appears in logs, error messages or raw-response dumps
   ([F18](f18-escape-hatches.md)).

**Per-language surface**
- **TypeScript:** `new Acme({ apiKey })`, or `{ clientID, clientSecret }` for OAuth2: `client_id`
  cased by the F7 initialism rule (ruling OD-41).
- **Python:** `Acme(api_key=...)`, or `client_id=` / `client_secret=` for OAuth2.
- **Go:** `option.WithAPIKey(...)`, or one `option.With<Opt>` per credential.
- Digest auth: Stainless skipped it on unsupported targets with `Security/DigestAuthNotSupported`
  (Warning). Which targets supported it is UNCONFIRMED. Stainlex v1 emits that Warning on every target
  until a target page specifies digest.

**Stainless behaviour honoured**
- The roles, the OAuth2 token lifecycle, retry of token requests, `- {}`, and sending all credentials
  when there are multiple keys: S2.
- The scheme shapes and `x-stainless-auth`: S3.
- Per-endpoint security: S19 (changelog, 2026-02-04) and S10.
- **Discrepancy.** The changelog (S19) names no opt-out, while S10 and S3 give
  `settings.per_endpoint_security: false`. Stainlex honours the opt-out.
- **Conflict.** A Stainless support article (S20) says SDKs generate no OAuth token management and
  recommends a pre-request hook. The client-settings guide (S2), which is the canonical docs page,
  documents generated client-credentials handling. Stainlex follows S2.
- OAuth2 client credentials was a paid Stainless feature. In stainlex it is free (P10,
  [D6](../06-decisions/decision-log.md); [pricing and tiers](../03-stainless-reference/pricing-and-tiers.md)).
- Reference: [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md).

**Out of scope**
- Workload-identity federation, AWS SigV4 and similar customer-specific schemes. In Stainless SDKs these
  were custom code ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)).
- WebSocket auth, which is [F14](f14-streaming-and-websockets.md).
- Webhook keys, which is [F17](f17-webhooks.md).

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S2: https://www.stainless.com/docs/sdks/configure/client/, retrieved 2026-10-28.
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S9: https://www.stainless.com/docs/reference/diagnostics/, retrieved 2026-10-28.
- S10: https://www.stainless.com/docs/reference/editions/, retrieved 2026-10-28.
- S19: https://www.stainless.com/changelog/codegen-support-for-per-endpoint-security, retrieved 2026-10-28.
- S20: https://support.stainless.com/articles/4983677245-how-does-stainless-handle-oauth-2-0-authentication, retrieved 2026-10-28.
- RFC 6749 §2.3.1 and §4.4: https://www.rfc-editor.org/rfc/rfc6749, retrieved 2026-10-28.

**Acceptance** (conformance scenarios)
1. A bearer scheme with `scheme_keyword: Token` sends `Authorization: Token abc`.
2. With edition `2025-10-08` and both `api_key` and `bearer_token` set, a request to an operation whose
   security lists only `BearerAuth` carries both headers. With edition `2026-01-30`, it carries only
   `Authorization`.
3. An operation with `security: [{}, {ApiKey: []}]` succeeds with no key and sends no auth header.
4. In the OAuth2 client-credentials flow, ten concurrent first requests cause exactly one token request.
   After a mock clock passes `expires_in`, the next request fetches a new token.
5. A token endpoint returning 503 twice and then 200 succeeds, after two retries spaced by the F12
   backoff.

**M1b status** (2026-11-04, tasks 42 and 48, `in-progress`). M1b task 42 built TypeScript
authentication for a bearer scheme, a basic scheme and an API key in a header. It reads
`scheme_keyword` and `disable_base64` from `x-stainless-auth` (the config's wins) and
`client_settings.opts.*.auth.role` and `nullable`. Acceptance 1 passes as `f11-acceptance-1`. Several
schemes without per-endpoint security send every supplied credential, in option order. Two supplied
schemes that write the same header name are refused as `multipleSecuritySchemes` (ruling T42-b). A
digest scheme raises `Security/DigestAuthNotSupported` (Warning) and is skipped for TypeScript
(ruling T42-a). Left, owner F11 (M2): OAuth2, an API key outside a header and per-endpoint security,
each refused as `securityScheme` or `multipleSecuritySchemes`, and acceptance 2–5 ([pending work](../05-roadmap/pending-work.md) §2).
Ruling P12-b: a config in which no option supplies every scheme of any one alternative of some written
operation's effective security (its own `security`, else the root list; `{}` or an empty list needs none)
is refused as `securityScheme`, because the client would send no credential (UNCONFIRMED, D38: Stainless
may build such a config as a credential-less SDK). A scheme name the spec does
not define stays in its alternative and raises `Security/SchemeNotFound` at that list (ruling P12-d).

**Ruling 2026-11-05** (M1b names page, [D57](../06-decisions/decision-log-phase-1.md)). The kind
`securityScheme`, which the M1b entries on this page name, is split into three, each owned by F11 (M2):
`unsupportedSecurityScheme` (a scheme whose credentials the TypeScript writer cannot send: only bearer,
basic and header API keys are written), `misplacedAuthKey` (an `x-stainless-auth` key on a scheme it does
not apply to) and `missingCredentialOption` (ruling P12-b: operations need credentials no client option
supplies). M10: a digest scheme does not count as supplied for TypeScript, because digest is not written
for it (`Security/DigestAuthNotSupported`, ruling T42-a). A client option bound to a digest scheme sends
nothing, so an operation only digest authenticates is refused as `missingCredentialOption`, and the message
says why the digest option does not count; an operation that offers digest or another alternative passes
once the other alternative is supplied. An operation that alternatively needs no authentication is
unaffected. Refusing is the P1-safe reading, and stays UNCONFIRMED (D38): no Stainless source says what it
builds for a digest-only operation.

**Note 2026-11-05** (second split, [D57](../06-decisions/decision-log-phase-1.md)). The earlier text on this page that refuses two supplied schemes writing the same header name as `multipleSecuritySchemes` (ruling T42-b) is now `duplicateAuthHeader`; `multipleSecuritySchemes` stays for several schemes under per-endpoint security. Wherever this page says `securityScheme`, read `unsupportedSecurityScheme`, `misplacedAuthKey` or `missingCredentialOption` (D57), the three kinds the ruling above splits it into. The text above is left as first written.

**M1b close, after the benchmark fixes** (2026-11-04, task 48 fix round 1). Ruling P12, recorded
above, is merged (91cc376): a config whose options supply no alternative of a written operation's
security is refused as `securityScheme`, and an undefined scheme name raises `Security/SchemeNotFound`.
Parked for M2, owner F11 and F20: generated test clients set only required options, so a client whose
credential options are all `nullable` sends nothing in its tests (ruling P12-c). The M0 end-to-end case
4b relies on that gap and needs a new trigger once it is fixed (ruling P12-e). Also for M2: the shipped
SDK's comment on a non-Latin-1 basic credential under `disable_base64` lacks its UNCONFIRMED label and
has no generate-time diagnostic, and `disable_base64` on a bearer or API-key scheme is refused without
a cited source (task 42; [pending work](../05-roadmap/pending-work.md) §2).

**M1b final fix wave** (2026-11-04). The P12-b refusal shape is located at `client_settings.opts`,
and its message's three-operation example cut and its once-per-scheme list are tested. Refusing
`disable_base64` beside a bearer token or an API key is labelled UNCONFIRMED (D38) in code as well as
here. The non-Latin-1 note under `disable_base64` keeps its UNCONFIRMED label on this page only: a
label must not ship into a customer's SDK runtime file.

**Note 2026-11-06** (D4b, T17, ruling 2026-11-05, narrowed by user ruling I1 the same day). This
applies to an operation whose only security alternative is `{}` (`security: [{}]`, no
authentication). The runtime is unchanged: it still sends the configured credentials, as the rules
above say. Only the operation's generated endpoint tests are written as skipped, with the reason and
the stainlex-only Warning `Test/ValueOmitted` ([F35](f35-tests-and-mock-server.md)). An operation with
`{}` beside a real alternative (optional authentication) keeps its tests, because the mock accepts
the credential alternative. Stainless's behaviour here is UNCONFIRMED.

**Note 2026-11-07** (M2a protocol tasks 42 and 43, ruling M2-Q16). Per-endpoint security is honoured
for TypeScript, so edition `2026-01-30` and later no longer raise `Config/NotYetHonoured` for it.
Under it, each method writes `__security` after `...options`: one alternative as an object, several
as an array, and `{}` when the operation has no effective security. The client sends the first
alternative whose options are all set. If none is set, it throws `<Client>Error` before sending. The
selection order and the error wording are UNCONFIRMED. An older edition, or
`per_endpoint_security: false`, writes no `__security`, and its output does not change.
`multipleSecuritySchemes` is removed. An API key in the query is now written under every edition
by the client's `authQuery` member, which the reference SDK has no counterpart of (UNCONFIRMED). An
OAuth2 scheme without a client-credentials token URL sends its token as a bearer token, as this
page's OAuth2 section says. `unsupportedSecurityScheme` now covers only an API key in a cookie,
owner F11 (phase 2). OAuth2 client credentials are refused as their own kind,
`oauth2ClientCredentials`, owner F11 (M2), until task 45 writes them.

A new kind, `authBoundTransport` (owner F11 (M2)), refuses a client option bound to a scheme whose
`send_*` transport sends it anywhere the scheme does not. A bound option is sent by its scheme
alone, and its transport is not written, so per-endpoint security can leave it out of a request.
A transport that repeats the scheme's own placement, meaning the same header or the same query
parameter, is accepted and sent once. This applies under every edition. It answers task 26 review
concern 7 and is UNCONFIRMED. The call is logged as decision OD-32 (M2 overnight decision log). Its
option (b), sending the transport beside the scheme under a non-per-endpoint edition, is the
additive reversal.

**Note 2026-11-07** (M2a protocol task 44, contract 6, rulings M2-Q35 and M2-Q36). The TypeScript
runtime has an OAuth2 client-credentials token manager, `internal/oauth.ts`. It is not shipped in
any SDK yet: task 45 writes the scheme and ships the file with it.
- The token request is a form `POST` of `grant_type=client_credentials`, plus `scope` (the sorted
  scopes, joined by spaces) when there are any. It authenticates with HTTP Basic over the
  form-encoded id and secret, and sends `__security: {}`, so it carries none of the client's other
  credentials. It follows the client's retry policy.
- One token is cached per sorted, de-duplicated scope set, and concurrent callers share one request.
  A failed request is forgotten. A token is replaced 30 seconds before its `expires_in` deadline; with
  no `expires_in`, it is kept until a 401.
- A response without a string `access_token` throws `<Client>Error`; `token_type` is not checked
  (UNCONFIRMED).
- A 401 to a call that sent a token discards that token, if it is still cached, and sends the call
  again at once with a fresh one, keeping its idempotency key and `X-Stainless-Retry-Count`. A call
  is replayed once, so a second 401 is `AuthenticationError`. Whether a failure of the replay is
  retried under the call's remaining retries, as it is, is UNCONFIRMED.
- The writer now writes `#selectHelpers` for a client with an OAuth2 client-credentials scheme under
  every edition, so the token request's `{}` is honoured. That case stays refused until task 45.
- The token request goes through the client's own request pipeline (UNCONFIRMED). So the token host
  also receives the client's `defaultQuery`, its `defaultHeaders`, the options it sends as headers or
  query parameters, the `X-Stainless-*` headers and, for an SDK with an idempotency header, an
  `Idempotency-Key`. RFC 6749 §3.2 has the server ignore parameters it does not recognise. Tasks 45
  and 46 re-check this against the fixture.
- `expires_in` is read only as a JSON number (RFC 6749 §5.1). A string value, such as `"3599"`, is
  treated as no expiry: the token is kept until a 401 replaces it (UNCONFIRMED).
- An `expires_in` of 30 or less (zero and negative values included) is already stale when it
  arrives, so every request fetches a new token. That is one token request per API request, though
  concurrent callers still share one. This follows the pinned formula and is UNCONFIRMED.
- The 401 replay is written only for a client with an OAuth2 client-credentials scheme, in the
  `authFields`, `authReplay` and `authMembers` slots. No other SDK carries it.

**Note 2026-11-07** (M2a protocol task 45, contract 6). The TypeScript writer writes OAuth2 client
credentials. The `oauth2ClientCredentials` refusal is removed, so `unsupportedSecurityScheme`
(an API key in a cookie, phase 2) is the only scheme refusal left besides `misplacedAuthKey`,
`authBoundTransport` and `duplicateAuthHeader`.
- `internal/oauth.ts`, the 401 replay, the token manager field and the `ClientCredentialsTokenManager`
  import are written only when a scheme has a client-credentials `tokenUrl`. An older-edition SDK
  without one does not move (Review Focus 4).
- The scheme's helper sends `Authorization: Bearer <token>` (or its `scheme_keyword`), and nothing
  while an optional client id or secret is unset. A required one is not checked for `null`.
- **Scopes.** Under per-endpoint security they come from the alternative `#selectHelpers` picks.
  `#selectHelpers` now returns each picked helper with what its alternative asks of the scheme, so an
  earlier alternative it skipped never supplies them. A request without `__security` under
  per-endpoint security uses the root list's scopes (UNCONFIRMED). Without per-endpoint security the
  helper writes the root list's scopes as a constant. The SDK model carries them as
  `ISecuritySchemeModel.rootScopes`: the scopes of the first root alternative that names the scheme
  (choosing the first is UNCONFIRMED).
- **Option names** are the config's own, cased by the F7 rule. `id` is a default initialism, so
  `client_id` is written `clientID`, as `account_id` is `accountID`. Ruling OD-41 confirms
  `clientID`; the casing stays UNCONFIRMED against a Stainless-generated OAuth2 SDK.
- An authorizationCode-only scheme is still sent its `value` option as a bearer token.
- Rulings OD-37 (the token request goes through the client pipeline, the replay keeps its retries,
  a string `expires_in` means no expiry), OD-5 and OD-32 are unchanged.

**Note 2026-11-07** (M2a status, protocol task 46, rulings M2-Q35, OD-37, OD-41 and OD-43). Acceptance
1–5 run as conformance scenarios in `packages/conformance/scenarios/authentication/`, with six more
`f11-*` scenarios beside them, and all of them pass on the TypeScript target. The OAuth2
pending-work row is ticked. An API key in a cookie stays refused (phase 2).
- **Fixtures.** There are three: `auth-legacy` (edition `2025-10-08`), `auth` (ApiKeyAuth, BearerAuth
  and QueryKey) and `auth-oauth` (OAuth plus KeyAuth, so `duplicateAuthHeader` keeps refusing OAuth
  beside a bearer scheme; lifting it under per-endpoint security is M3 work, OD-43). The token route
  is the scenario's own `POST /oauth/token`, served for `https://auth.conformance.invalid`. Each
  OAuth scenario lists the origins it expects, which proves the token request went to the `tokenUrl`
  host.
- **Acceptance 4 ruling (M2-Q35).** The expiry runs on real time, not a mock clock. The token answers
  `expires_in: 31`, which against the 30 s skew is fresh for 1 s. A later call made with `waitMs:
  1500` (a new scenario call field) therefore fetches a second token. Removing the wait leaves one
  token POST, so the scenario fails, which shows the wait is what ages the token.
- **Pinned by the scenarios.** All ten concurrent calls share a single token POST. Its body is
  exactly `grant_type=client_credentials&scope=read`, and its `Authorization` is
  `Basic Y2lkOmNzZWNyZXQ=`. Retries of the token POST send `x-stainless-retry-count` 0, 1 and 2,
  with gaps in the F12 bands. The token POST also carries an `Idempotency-Key`, which its retries
  reuse; that comes from OD-37 and is UNCONFIRMED.
- **UNCONFIRMED, as scenarios.**
  - `f11-optional-auth-with-key`: the first satisfiable alternative is `{}`, so a key that is set is
    not sent.
  - `f11-token-rejected-replayed`: the replay keeps `x-stainless-retry-count` `0` (OD-37).
  - `f11-token-rejected-twice`: a second 401 ends the call as `status` 401.
- The vitest test that was named `f11-acceptance-1` is now `a scheme keyword replaces Bearer` (D66).

**Dated note, 2026-11-07 (M2a task 57, from the task 46 review, M2).** Three more pinned token-POST
details are UNCONFIRMED against a Stainless source:
- the token POST carries no `x-api-key` (`f11-acceptance-2-b`; OD-37's no-leak reasoning);
- its body is the form `grant_type=client_credentials&scope=read` (`f11-acceptance-4`, `-5`);
- its `Authorization` is the `Basic` client pair (`f11-acceptance-4`, `-5`).
The body and header follow RFC 6749 §2.3.1 and §4.4.2, not a cited Stainless SDK.


**Note 2026-11-10** (M3 task 222, OD-59 follow-up). A header parameter whose name, in any case, is
the `name` of a valid `apiKey` scheme sent in a header that a client option binds by
`auth.security_scheme` is client-managed, like a `default_headers` key (OD-59): it leaves the
method's params, signature, tests and README example, and the client sends it. A scheme no option
binds, an `apiKey` in the query and an `http` scheme's `Authorization` are not covered; the last
stays open (owner F11, phase 2). Under per-endpoint security the header is client-managed on every
method, though the client sends it only where the operation's security picks the scheme. The rule is UNCONFIRMED
against Stainless. A scheme the config alone defines (`security_schemes`, a name the spec lacks)
counts, as "Scheme sources" above allows; the derived Anthropic parity config uses that form.

**Note 2026-11-10** (M3 task 222 fix round 1, ruling OM-9). This corrects the note above. Under
per-endpoint security, an auth-scheme header is client-managed only on a method whose effective
security (its own `security`, else the root list) names the scheme in some alternative. On any
other method, one with `security: []` or one whose alternatives name only other schemes, a declared
header parameter of that name stays a params field, because the client would not send it there.
With per-endpoint security off, every supplied credential is sent on every request (contract 4),
so the header stays client-managed on every method.


**Note 2026-11-10** (M3 task 235, OD-43). Lifting `duplicateAuthHeader` under per-endpoint
security is re-owned to F11 (phase 2). This replaces "M3 work" in the M2a status note above, which is
left as first written; the TypeScript owner table already names F11 (phase 2). Task 222's derived
auth block holds one scheme, and the reference SDK's two credentials write different headers
(`X-Api-Key` and `Authorization`). So no evidence shows two schemes that share a header. Two paths
would still lose a credential silently if the refusal were lifted:
- A request without `__security`, such as a custom `client.get` or `client.post`, sends every
  scheme's helper.
- An alternative that requires two such schemes together sends both.

Lifting the refusal therefore needs a stainlex rule for the request without `__security`, and no
source supports one (UNCONFIRMED).

---

**Depends on:** [F3](f03-editions.md), [F10](f10-client-and-environments.md), [F12](f12-retries-timeouts-idempotency.md)
**Applies:** [P6, P7, P9, P10](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M3 task 240, round 3, D86, ruling M74): status `built`.** Acceptance 1 to 5 pass in TypeScript, the only phase 1 target, as the scenarios `f11-acceptance-1`, `-2-a`, `-2-b`, `-3`, `-4` and `-5` (`authentication` row). Owned by phase 2 and not holding the page:
- lifting `duplicateAuthHeader` under per-endpoint security (OD-43): F11 (phase 2), task 235 note above;
- an `http` scheme's `Authorization` as a client-managed header parameter (task 222 note above), the async `ApiKeySetter` (OM-12), an API key in a cookie, `missingCredentialOption`, `misplacedAuthKey`, `authBoundTransport`, non-Latin-1 basic credentials and `disable_base64`: F11 (phase 2);
- the WebSocket upgrade 401 replay under OAuth2: F14 (phase 2, OM-6);
- the derived Anthropic parity config holds the API key scheme only; the bearer scheme and `authToken` rows are config input, owned by the real Stainless config (phase 2, `stainlex adopt`, OM-13).

**2026-11-10 (M4 task 308, D103): carry-over evidence verdicts.** Sources: recon R4 and R5 (pinned SHAs, retrieved 2026-11-10) and the [M4 design](../07-implementation/phase-2/m4-design-v1.md) §3.4 and §5. A file counts only under the provenance rule (design §3.4, D103 item 2: Stainless banner on a release before the generator switch; a bannerless runtime file only when identical across two independent same-vintage SDKs). "Phase 3" below means owner "phase 3, re-check on new evidence" (D103 item 4); the diagnostic or refusal stays. No status change.

- `duplicateAuthHeader`: **provenance check failed, so the row is re-owned.** R5 §10 reads openai-node `src/client.ts` at b7fe31a0 (release 7.55.0, 2026-11-10). That file's banner reads "generated from our OpenAPI spec by Castiron", not Stainless, and its commit post-dates the Castiron switch (2026-08-12), so it never counts. Owner: phase 3. A lead for that re-check, not a verdict: `src/client.ts` at v7.0.0 (cf810ed5, release commit 2026-07-27) carries the Stainless banner, mentions `adminAPIKeyAuth` and defaults `options.__security ?? { bearerAuth: true }`; it was not read for the full rule.
- An `http` scheme's `Authorization` as a client-managed header: PARTIAL (R5 §10; AN `client.ts:452-495`). The evidence shows omit-by-null and override-by-header, not the method-parameter question. Owner: phase 3.
- `disable_base64` on a non-basic scheme: PARTIAL, schema only (R5 §10; the docs list it under basic only). No generated basic-auth SDK found. Owner: phase 3.

**2026-11-10 (M5c task 490, evidence triage).** Rule: [provenance appendix](../07-implementation/phase-2-plan-v1.md) (banner before any generator switch; a line in a generated file from a bot codegen commit; identical across independent SDKs). "Phase 3" means owner "phase 3, re-check on new evidence". Pins and citations: [M5 TypeScript pool](../07-implementation/phase-2/m5-typescript-pool-v1.md). 
- `duplicateAuthHeader` (ON-5): **ADMITTED, M5c task 508.** openai-node v7.0.0 (`cf810ed5`, 2026-07-27) `src/client.ts` has the Stainless banner and predates the Castiron switch. Its per-endpoint `__security` mechanism came in bot commit `f711b1c0` (`client.ts:565-616@cf810ed`, `request-options.ts:80`). Its `?? { bearerAuth: true }` default (`:696,793,1176`) came from `a2573817`, a human patch re-committed by the bot, so that line is **not admitted**. Four independent bannered SDKs (Finch, keycard, chunkify, grid) each write two schemes to `Authorization` and default a request without `__security` to every scheme, in declaration order, the later replacing the earlier on a shared header. This closes the "no source supports a rule for the request without `__security`" gap in the 2026-11-10 task 235 note. Still refused: an alternative needing two same-header schemes together (no source), and the case with per-endpoint security off.
- Cookie API key: **ADMITTED, M5c task 509**, one bannered bot-authored instance (`promptingcompany/sdk-typescript client.ts:375-380@37288de`): the credential is a client option and is sent as a header named by the cookie's name. Single source, so only that shape.
- `ApiKeySetter`: **phase 3.** The only bannered copies are openai-node (`client.ts:250,265@cf810ed`, from human PR #1587, `51c8c022`) and anthropic-sdk-typescript (human `f09faaee`); both fail the line rule.
- `missingCredentialOption`: **phase 3.** A refusal about stainlex config; no Stainless output to settle it.

**2026-11-13 (M5c task 508, ON-5): `duplicateAuthHeader` is lifted under per-endpoint security.**
- **Provenance check of the all-schemes default (controller ruling, task 490).** `git log -S` was **not run**. The pinned caches (`test/reference/.cache/<fixture>-source`) are hash-checked file trees with no `.git`, no clone of the four repositories exists on this machine, and the task may not read the network. Authorship of the `options.__security ?? { <every scheme> }` line is therefore unverified by git (UNCONFIRMED). The fallback is the banner plus the file evidence:
  - each `src/client.ts` carries the Stainless banner on line 1;
  - the same construct sits at Finch `client.ts:802@12469f5` (`{ bearerAuth: true, basicAuth: true }`), keycard `client.ts:765@85b7fd2` (`{ bearerAuth: true, oAuth2Auth: true }`), chunkify `client.ts:773@79c40f3` (`{ projectAccessTokenAuth: true, teamAccessTokenAuth: true }`) and grid `client.ts:957@417cbde` (`{ basicAuth: true, agentAuth: true, webhookSignatureAuth: true }`);
  - each default lists every scheme in the order its `authHeaders` calls the helpers (Finch `:328-329`, keycard `:275-276`, chunkify `:305-306`, grid `:474-476`).
  These are four independent vendors, so the admission rests on Appendix A's clause (a), identical across independent SDKs. The openai-node finding (`a2573817`, a human patch narrowing the default to `{ bearerAuth: true }`) is carried from task 490 and was not re-verified here. grid's other pin, `f876a478`, has no `__security` default.
- **Heads.** Finch (`12469f5`), keycard (`85b7fd2`) and chunkify (`79c40f3`) are bannered heads of non-OpenAI vendors, as task 490 pinned them on 2026-11-10; they were not re-checked, because the task reads no network. The generator switch is per vendor, and none of these three files carries another generator's banner. grid is left out of this sentence: it has two pins, so `417cbde` is not established as its head.
- **Behaviour.** With per-endpoint security on, schemes that write the same header are written. The writer already does what the four SDKs do, through `#selectHelpers` (protocol task 43):
  - a method's `__security` picks the scheme it sends, and `security: []` writes `__security: {}`;
  - a request without `__security`, such as `client.get`, sends every scheme's helper in declaration order through `buildHeaders`, so the later scheme's value replaces the earlier one on the shared header (`openai-node-7.0.0 src/internal/headers.ts:72-96`);
  - an unset optional credential leaves the earlier value standing, because `buildHeaders` skips an `undefined` value (`headers.ts:59`).
  So the change is the refusal alone (`SecuritySchemeShapeService`).
- **Still refused (`duplicateAuthHeader`, owner F11 (phase 2)).**
  - Per-endpoint security off: every credential is sent on every request (contract 4), so one would be lost.
  - An alternative of a written method, or of a websocket handshake, that requires two schemes on one header together. No source writes this.
  - Two API keys in one query parameter. No source, and `authQuery` would repeat an object key.
- **Departures from the pinned shape, kept from protocol task 43.**
  - `authHeaders(opts)` reads `__security` through `#selectHelpers`; the pinned SDKs take a `schemes` argument, `authHeaders(opts, schemes)`.
  - An unset credential's helper returns `buildHeaders([{ Authorization: undefined }])`, not `undefined`. The merge result is the same.
  - `validateHeaders` checks nothing.
  Following the pinned signature would move every per-endpoint SDK's `client.ts` (the `auth` and `auth-oauth` conformance fixtures), so it was not done here. The runtime files are unchanged.
- **Tests.** `authentication.acceptance.spec.ts`, describe block "two schemes on one header under per-endpoint security". It covers two bearer schemes, plus the Finch pair (bearer and basic) and the keycard pair (bearer and OAuth2 client credentials). The keycard pair builds and compiles, and a request without `__security` fetches one token and sends it as the later scheme. A method naming either scheme sends only that one. The conformance scenario is `client/f11-shared-header` on the new fixture `auth-shared-header`: the method sends `Bearer first`, and `client.get` sends `Bearer second`.

Later dated notes: [Authentication dated notes](f11-authentication-notes.md).

**Note, 2026-12-25 (D168).** The phase renumber moves the Studio and language server to phase 4 and gives phase 3 to the CLI, MCP, docs and code-sample features. The 2 open entries in this page's front matter that named `phase 3` now name `phase 4`. No criterion changed.
