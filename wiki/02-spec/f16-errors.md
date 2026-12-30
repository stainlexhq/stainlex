---
id: F16
title: Error hierarchy
status: built
area: runtime
phase: 1
depends_on: [F10, F12]
stainless_keys: []
---

# F16 — Error hierarchy

**Area: runtime · Phase 1 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. Every generated SDK raises errors from one fixed hierarchy:
- a connection error, with a timeout subclass;
- a status error per common HTTP status;
- a catch-all for everything else.

User code catches these classes by name, so the class names and the status-to-class mapping are part of
the **public surface** (P2). They must be identical to the Stainless SDK being replaced. F16 owns no
config key: Stainless had no knobs for the hierarchy.

**Must do**
- Generate the hierarchy in every SDK target, using the client's name as the root prefix, e.g.
  `LithicError` or `AcmeError`.
- Export every class from the package's public entry point.
- Document every class in the README errors section ([F34](f34-readme-and-repo-scaffolding.md)).

**Target contract** (tested by [F20](f20-target-contract.md))
1. **Shape** (TypeScript names shown. Python differs slightly, and the other targets map the classes in
   the per-language notes):

```
<Client>Error
└── APIError
    ├── APIUserAbortError           user cancelled the request
    ├── APIConnectionError          no response received
    │   └── APIConnectionTimeoutError
    └── (status errors)
        ├── BadRequestError            400
        ├── AuthenticationError        401
        ├── PermissionDeniedError      403
        ├── NotFoundError              404
        ├── ConflictError              409
        ├── UnprocessableEntityError   422
        ├── RateLimitError             429
        └── InternalServerError        >= 500
```

   Any other non-2xx status raises the base status error. That is `APIError` in TypeScript and
   `APIStatusError` in Python.
   The *status-to-class mapping* is the cross-target contract. Class names and nesting are per language,
   and they are kept exactly as Stainless generated them (P2).
2. **Fields.** Every status error carries:
   - `status`
   - the response `headers`
   - the parsed JSON body (`error` / `body`), or the raw text when the body is not JSON
   - the request ID read from `x-request-id`

   Connection, timeout and abort errors carry no status, headers or body. Connection errors keep the
   underlying cause.
   - **Note, 2026-11-07 (M2a task 31, M2-Q15, D79).** The TypeScript `APIError` now has
     `readonly requestID: string | null | undefined`, read in its constructor from the response
     headers through the one runtime constant `requestIDHeader` (`runtime/src/internal/headers.ts`),
     which `withResponse()` and `_request_id` also use. It is `null` when the response sent no such
     header, and `undefined` when no response arrived (connection, timeout and abort errors).
     - **The header is `x-request-id`, UNCONFIRMED.** The READMEs cited above name `x-request-id`; the
       runtime reference, Anthropic 0.85.0, reads its own API's `request-id` (`core/error.ts:20`,
       `:35`); lithic-node v0.143.0 reads none. So the AN parity case
       `wire.models.retrieve.request-id` stays `needsRealConfig`.
     - Only `requestID` is added. AN's fifth constructor argument, `type`, is Anthropic's own and is
       not written. Every class name and message is unchanged (P2).
   - **Note, 2026-12-05 (M7 task 638, parity round 3, Python).** Python's status error has no request
     ID, as O, lithic, I, L and H. A and P read different headers, so whether theirs is customer code is
     UNCONFIRMED ([F22 surface notes](f22-python-surface-2.md)). The [F20](f20-target-contract.md) Python
     divergence of `f16-acceptance-2` compares none.
3. **Message.**
   - The message is the body's `message` field (stringified if it is not a string). If there is no such
     field, the whole body is serialised. If there is no body, the fallback message is used.
   - The message is prefixed with the status: `"<status> <message>"`.
   - A status with no body gives `"<status> status code (no body)"`. Neither gives
     `"(no status code or body)"`.
   - The fallback texts are `Connection error.`, `Request timed out.` and `Request was aborted.`
4. **Raised after retries.** A retryable failure surfaces only after [F12](f12-retries-timeouts-idempotency.md)
   retries are exhausted. The error raised is the last attempt's.
5. **Client-side errors** use the root class `<Client>Error`, never an `APIError`:
   - missing required options ([F10](f10-client-and-environments.md));
   - an ambiguous URL;
   - no next page ([F13](f13-pagination.md));
   - unsatisfiable auth ([F11](f11-authentication.md)).

   Webhook verification failures follow each language's existing class ([F17](f17-webhooks.md)). In
   Python that class is `APIWebhookValidationError`, under `APIError`.
6. **Response validation failure** is its own class, specified in [F19](f19-serialisation-and-presence.md).
7. **No secrets.** Error messages and string forms never include credential values
   ([F18](f18-escape-hatches.md)).

**Per-language surface**
- **TypeScript:** the shape above (S25).
- **Python** (S35): the tree is `<Client>Error`, then `APIError`, then:
  - `APIConnectionError`, with the subclass `APITimeoutError`. Note the name: it is not
    `APIConnectionTimeoutError`.
  - `APIStatusError`, the parent of all eight status classes. That includes the 409 `ConflictError`,
    which raw 02 §1 did not list for Python.
  - `APIResponseValidationError`.
  - `APIWebhookValidationError`.

  There is no `APIUserAbortError`.
- **Go:** a single `*<pkg>.Error` with `StatusCode`, the request and the response, plus `DumpRequest`
  and `DumpResponse`. Callers use `errors.As`. There is no per-status type, and Stainless's Go SDKs keep
  it that way.
- **Java and Kotlin** ([F24](f24-java.md), [F25](f25-kotlin.md)):
  - `<Client>ServiceException` subclasses `BadRequestException`, `UnauthorizedException`,
    `PermissionDeniedException`, `NotFoundException`, `UnprocessableEntityException`,
    `RateLimitException`, `InternalServerException` and `UnexpectedStatusCodeException`.
  - Also `<Client>IoException`, `<Client>RetryableException` and `<Client>InvalidDataException`.
  - **There is no 409 class.** A 409 is `UnexpectedStatusCodeException`, kept for parity.
- **Ruby, PHP, C#:** specified on their target pages. Stainless's Ruby and PHP SDKs include a 409
  `ConflictError` ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)).

**Stainless behaviour honoured**
- The TypeScript class tree, the status mapping, the fields and the message format are confirmed in
  lithic-node (S25).
- The Python classes are confirmed in lithic-python `_exceptions.py` (S35, listed below; it postdates
  raw 05's source table).
- Java's classes come from S32.
- The cross-language table and Go's single error type come from
  [raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md).
- 401 is `AuthenticationError` in TypeScript and Python but `UnauthorizedException` in Java. Each name is
  kept per target.
- Reference: [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md).

**Out of scope**
- Typed error bodies per operation, generated from each operation's 4xx schemas. Stainless did not
  generate these. Adding them would change the public surface, so it would need an edition (P9).

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S25: https://raw.githubusercontent.com/lithic-com/lithic-node/main/src/core/error.ts, retrieved 2026-10-28.
- S32: https://github.com/lithic-com/lithic-java, retrieved 2026-10-28.
- S35: https://raw.githubusercontent.com/lithic-com/lithic-python/main/src/lithic/_exceptions.py, retrieved 2026-10-28.
- READMEs of openai-python, openai-go and lithic-go, retrieved 2026-10-28
  ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)).

**Acceptance** (conformance scenarios)
1. For each status in {400, 401, 403, 404, 409, 422, 429, 500, 503, 418}, the mock returns that status
   and every target raises the class in its mapping table. 418 raises the base status error.
2. A 404 with body `{"message": "no such card"}` gives the message `404 no such card` (TypeScript),
   with `status` 404 and the request ID from `x-request-id`.
3. A refused TCP connection raises the connection error after 3 attempts. A hung server raises the
   timeout subclass.
4. Aborting an in-flight TypeScript request raises `APIUserAbortError`, and the request is not retried.

- **Note, 2026-11-07 (M2a task 31, Gate M2-Q15).** The four acceptance items are the conformance
  scenarios `f16-acceptance-1` to `-4` in `packages/conformance/scenarios/errors/`, on the `client-core`
  fixture. Two more cover contracts 3 and 4: `f16-message-forms` (`404 {"code":1}`, the whole body
  `404 {"detail":"x"}`, `404 status code (no body)` and `404 oops`) and `f16-last-attempt` (503, 503,
  404 raises `not_found`).
  - **The class is checked through a neutral key.** The harness's `IExpectedError` gained
    `errorClass?: string`, and each driver reports `errorClass` for a status error: `bad_request`,
    `authentication`, `permission_denied`, `not_found`, `conflict`, `unprocessable_entity`,
    `rate_limit`, `internal_server`, or `api` for the base status error. The TypeScript driver maps
    its class names to these keys, so acceptance 1 compares the status-to-class mapping (the
    cross-target contract) while the class names stay shape (F20 policy rule 5). Connection, timeout,
    abort and client errors report no key.
  - Acceptance 1 runs with `max_retries: 0`; acceptance 3's timeout half uses the request options
    `timeout: 200` and `max_retries: 0`; acceptance 4 aborts after 100 ms against a hung server.

**M0 status** (2026-10-29, `in-progress`). Rulings G*n* are in
`.superpowers/sdd/m0-generation-plan-v1/progress.md`.
- **Built** for TypeScript: `<Client>Error` > `APIError` > the status classes, with
  `"<status> <message>"` messages. The rest lands in M2.
- **No request ID until M2** (G24). M0 follows the lithic-node v0.143.0 parity reference, whose status
  errors carry no request ID, so requirement 2's `x-request-id` field and that part of acceptance 2
  fail until then. Adding the field is non-breaking; M2 decides it with the rest of F16, after checking
  other Stainless SDKs.
  - **Note, 2026-11-07 (M2a task 31, D61).** The runtime reference is now Anthropic 0.85.0, not
    lithic-node v0.143.0. The request ID is added in M2a (contract 2's note, M2-Q15), so requirement 2
    and acceptance 2 hold for TypeScript.

---

**Depends on:** [F10](f10-client-and-environments.md), [F12](f12-retries-timeouts-idempotency.md)
**Applies:** [P2, P7](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**2026-11-10 (M3 task 240, D86): status `built`.** Acceptance 1 to 4 pass as the conformance scenarios `f16-acceptance-1` to `-4` (`errors` row), in the M2b and M2c proof runs. Nothing the page owns is open.

**2026-11-15 (M5 task 426, fix round 1).** Acceptance 4's scenario now aborts after 1000 ms instead of 100 ms, against
the same route that never answers (`hang`). The scenario means "the client aborts while the request is in flight";
on a loaded machine the Python client's first request took up to 106 ms to reach the server, so the 100 ms abort
sometimes fired before the request existed ("expected 1 requests, recorded 0"). The window is the scenario's, so
every target reads the same change; the expectation (one request, the abort error, no retry) is unchanged.

**Status note, 2026-12-26 (M10, CB-1, contract 2).** The CLI prints an error body that is not JSON as it was sent, through
its terminal rule, and cuts one longer than 8 KiB with a note. It reads the body from the response, because the Go SDK's
error keeps only what it could read as JSON.
