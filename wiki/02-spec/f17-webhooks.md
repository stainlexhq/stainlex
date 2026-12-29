---
id: F17
title: Webhook verification and unwrap
status: built
area: runtime
phase: 1
depends_on: [F1, F6, F7, F10, F16]
stainless_keys: ["resources.*.methods.*.event_types", "resources.*.methods.*.webhook_key_opt", "resources.*.methods.*.webhook_key_opt.name", "resources.*.methods.*.webhook_key_opt.encoding", "resources.*.methods.*.discriminator", "resources.*.methods.*.description", "resources.*.methods.*.summary"]
---

# F17 — Webhook verification and unwrap

**Area: runtime · Phase 1 · Stainless parity: full · Free in stainlex (P10)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. A **webhook unwrap** is a generated method that takes an incoming webhook request's raw body
and headers. It verifies the signature using the Standard Webhooks HMAC scheme, then parses the payload
into a typed event union. API consumers use it in their webhook handlers instead of hand-rolling
signature checks.

**Must do**
- **Declare the method.**
  - A method with `type: webhook_unwrap` can sit under any resource, and the customer chooses its name,
    e.g. `client.webhooks.unwrap`.
  - The keys are `event_types`, `webhook_key_opt`, `discriminator`, `description` and `summary`, plus
    `skip`, `only`, `deprecated` and `document` ([F6](f06-resources-and-methods.md)).
  - `description` and `summary` are documented for `websocket` methods as well. They are listed here
    once, to keep a single owner.
- **Event source.**
  - Events come from the OpenAPI 3.1 top-level `webhooks` section ([F1](f01-openapi-ingestion.md)).
  - `event_types` maps event names to webhook operations. When it is empty, names are inferred and every
    webhook operation is used.
  - Validation errors:
    - no `webhooks` section: `Webhook/OASWebhooksMissing` (Error), and the method is skipped;
    - a named operation that is missing: `Webhook/OperationNotFound` (Error);
    - a body that is not `application/json`: `Webhook/UnsupportedContentType` (Error).
- **Event union.**
  - `discriminator` (a field name, or an OpenAPI discriminator object) selects the variant.
  - The return type is a union of the event models ([F7](f07-models-and-naming.md)).
- **Key option.**
  - `webhook_key_opt` names a client option ([F10](f10-client-and-environments.md)), usually nullable
    and reading `<PREFIX>_WEBHOOK_SECRET` or similar.
  - The object form `{name, encoding}` sets `encoding` to `base64` (the default) or `utf-8`.
  - `null` or an omitted key produces an **unverified** variant that only parses. Stainless customers
    commonly declared both, e.g. `unwrap` and `unsafe_unwrap`.

**Target contract** (tested by [F20](f20-target-contract.md))
1. **Inputs.** The verified method takes the raw body (string or bytes) and the request headers.
   Re-serialised JSON is not accepted, because it breaks the signature.
2. **Required headers.**
   - `webhook-id`, `webhook-timestamp` and `webhook-signature` must all be present, matched
     case-insensitively.
   - A missing header raises a verification error naming it.
3. **Key resolution.**
   - The key is taken from the explicit argument, then the client option, then its environment variable.
   - No key raises a client error saying how to set one.
   - With `base64` encoding, an optional `whsec_` prefix is stripped and the rest is base64-decoded.
   - With `utf-8` encoding, the key's bytes are used as they are.
4. **Signature.**
   - The signed content is `<webhook-id>.<webhook-timestamp>.<raw body>`.
   - The signature is HMAC-SHA256 with the key, base64-encoded.
   - `webhook-signature` holds space-separated `v1,<sig>` entries. The webhook is accepted if **any**
     entry matches, which supports key rotation.
   - Comparison is constant-time.
5. **Timestamp.** The timestamp is Unix seconds and must be within **300 s** of the current time in
   either direction. Otherwise the SDK raises "too old" or "too new". The clock is injectable for tests.
6. **Errors.** Verification failures raise a dedicated webhook-verification error, and each language
   keeps its existing class ([F16](f16-errors.md)). Python's is `APIWebhookValidationError`, under
   `APIError`, confirmed in lithic-python `_exceptions.py`. Other targets root the class at `<Client>Error`
   until their Stainless class is confirmed.
7. **Parsing.**
   - After verification, the body is parsed as JSON into the event union by the discriminator.
   - An unknown discriminator value still parses as the union's unknown or base shape, so new event
     types do not crash the receiver ([F19](f19-serialisation-and-presence.md)).
8. **Unverified variant.** It performs step 7 only, and its docs state that it skips verification.
9. **Asymmetric `v1a` (ed25519) signatures** are out of scope until a Stainless SDK is shown to use them.

**Per-language surface**
- **TypeScript:** `client.webhooks.unwrap(body, { headers, key? })`, built on the `standardwebhooks`
  package. lithic-node delegates to that library (S27). **M2b note (2026-11-07):** lithic-node v0.143.0
  (`LI-M2b 1`) differs, and the generated form wins (P2): the verified method is
  `parse(body, { headers, secret? })`, synchronous, returning the event union; there is also
  `parseUnsafe(body)`, `verifySignature(body, headers, secret?)` and a positional
  `unwrap(payload, headers, secret?)`. See the amendment below.
- **Python:**
  - `client.webhooks.unwrap(body, headers=...)`, plus the unverified variant.
  - The `standardwebhooks` dependency sits behind an extra (`<pkg>[webhooks]`), named by
    `targets.python.options.standardwebhooks_extra_name` ([F22](f22-python.md)).
- **Go:** `client.Webhooks.Unwrap(body, headers)` returning `(Event, error)`.

**Stainless behaviour honoured**
- The method keys come from S3. Declaration, the 3.1 `webhooks` source, the key option, the `whsec_`
  prefix and the verified-plus-unverified pattern come from S6.
- Webhook helpers were a **paid** Stainless feature. In stainlex they are free (P10,
  [D6](../06-decisions/decision-log.md); [pricing and tiers](../03-stainless-reference/pricing-and-tiers.md)).
- Customers chose their own method names: OpenAI uses `unwrap`/`verify_signature`, and Lithic uses
  `parse`/`parse_unsafe`/`verify_signature` ([raw 02 §1](../99-method/raw/02-sdk-runtime-and-targets.md)).
- The 300 s tolerance, multi-signature matching and prefix handling are **not in the Stainless docs**.
  They come from the `standardwebhooks` library (S29) that Stainless-generated code delegates to (S27).
  The Standard Webhooks spec itself says only "some allowable tolerance" (S30).
- Reference: [SDK runtime features](../03-stainless-reference/sdk-runtime-features.md).

**Out of scope**
- Sending webhooks, retrying deliveries and de-duplicating by `webhook-id`. Those are receiver
  application logic.
- Non-Standard-Webhooks signature schemes, such as Stripe-style headers. They need custom code.

**Evidence** — S-numbers refer to [raw 05](../99-method/raw/05-spec-runtime-research.md).
- S3: https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- S6: https://www.stainless.com/docs/sdks/configure/webhooks/, retrieved 2026-10-28.
- S27: https://raw.githubusercontent.com/lithic-com/lithic-node/main/src/resources/webhooks.ts, retrieved 2026-10-28.
- S29: https://raw.githubusercontent.com/standard-webhooks/standard-webhooks/main/libraries/javascript/src/index.ts, retrieved 2026-10-28.
- S30: https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md, retrieved 2026-10-28.

**Acceptance** (conformance scenarios, using the Standard Webhooks test vectors)
1. A correctly signed payload with a `whsec_` key returns the typed event whose discriminator matches.
2. A header holding two signatures, one stale and one valid, is accepted.
3. A timestamp 301 s old raises the verification error. One 299 s old passes.
4. A body altered by a single byte raises the verification error.
5. With `webhook_key_opt: null`, only the unverified method is generated, and it parses without headers.

**M2b amendment** (2026-11-07, task 60; M2-Q25, MB-12). lithic-node v0.143.0 and `standardwebhooks` 1.0.0 were read
([TypeScript output observed](../03-stainless-reference/typescript-output-observed.md#m2b-reads-2026-11-07),
`LI-M2b 1` to `3`). The library's behaviour (`whsec_` strip, base64 key, 300 s tolerance, first matching `v1`
entry) matches contracts 3 to 5. The generated TypeScript form differs from the line above and from MB-12 in
these ways, and tasks 79 and 80 follow this note:
1. **Surface.** The verified method takes `(body, { headers, secret? })`, with the per-call key named `secret`
   (whether the name comes from `webhook_key_opt` is UNCONFIRMED). The unverified variant is `parseUnsafe(body)`.
   Lithic also generates `verifySignature` (returns nothing) and a positional `unwrap(payload, headers, secret?)`
   returning an untyped object; which method is the declared `webhook_unwrap` is UNCONFIRMED. All are synchronous
   and take a string body.
2. **Skipped verification.** The verified `parse` skips verification when `headers` is `undefined`, as lithic does.
3. **Errors (changes contract 2 and contract 3 for TypeScript).** A missing key and a missing header each throw a
   plain `Error` from the generated code: the key error names the client option and the environment variable;
   the header error is `Could not find <header> header`. Neither is a `WebhookVerificationError` and neither is
   rooted at the client's error class. A bad signature or timestamp raises the library's
   `WebhookVerificationError`, which `LI-M2b 3` shows extends `Error` only.
4. **Key resolution.** Per-call `secret`, else the client option (`webhookSecret`, `string | null`, default `null`),
   which reads its environment variable. An explicit `null` throws.
5. **`encoding: utf-8`.** Lithic builds `Webhook` with no options, so it never uses the library's `{ format: 'raw' }`.
   How Stainless renders `utf-8` is UNCONFIRMED.
6. **Versions.** Lithic depends on `^1.0.0` and its lockfile resolves 1.0.0; 1.1.1 has the same verification rules
   (`LI-M2b 3`).

**M2b note** (2026-11-07, task 80; rulings OD-33 and OD-34). How the TypeScript writer applies the amendment above:
1. **One method per config method (OD-33).** Each `webhook_unwrap` method writes exactly one method under its
   configured name. A verified one takes lithic's `parse` shape, `(body, { headers, secret })`; an unverified one
   takes lithic's `parseUnsafe` shape, `(body)`. Lithic's extra positional `unwrap` and `verifySignature` are not
   written beside it.
2. **A verified method never skips verification (OD-34).** This deliberately diverges from amendment item 2:
   `headers` is required in the method's type, and a call without it throws a plain `Error` before the body is
   parsed. Lithic's `parse` only parses in that case. The unverified method stays `(body)`.
3. **Dependency.** `standardwebhooks` `^1.0.0` is declared in `dependencies` only when a verified method is written.
   A missing header raises the library's `WebhookVerificationError` (`verify` reads the headers itself), not lithic's
   plain `Could not find <header> header` (UNCONFIRMED choice).
4. **Headers type and `utf-8` keys** (appended 2026-11-07, task 80 fix round 1). `headers` is typed
   `Record<string, string>`, narrower than lithic's headers-like parameter: Node's `IncomingHttpHeaders` and a fetch
   `Headers` are not accepted, and a `Headers` object passed from JavaScript has no own keys, so it fails as missing
   headers (UNCONFIRMED; widening it is a follow-up). A `null` `headers` is the missing-headers error. A `utf-8` key is
   passed to the library as its UTF-8 bytes with `format: 'raw'`, so a non-ASCII key verifies.

**2026-11-07 (M2b task 81): conformance status.** The `webhooks` fixture (`packages/conformance/fixtures/webhooks/`, an
OpenAPI 3.1 spec with the webhooks `card.created` and `card.updated`, discriminator `type`, and no HTTP paths) gives
the `webhooks` resource three methods: `unwrap` (`webhook_key_opt: webhook_secret`, base64), `unwrap_raw`
(`webhook_raw_secret`, `encoding: utf-8`) and `unsafe_unwrap` (`null`). Eleven scenarios under
`packages/conformance/scenarios/webhooks/` pass against the TypeScript target. Each sends no request; the driver signs
the payload at run time (task 66's `webhook` directive).

| Id | Proves |
|---|---|
| `f17-acceptance-1` | A `whsec_` key and one valid signature give the `card.created` event (key from the client option) |
| `f17-acceptance-2` | `[stale, valid]` is accepted (key from the per-call `secret`, OD-12) |
| `f17-acceptance-3` | A timestamp 301 s old is the verification error; one 299 s old gives the event |
| `f17-acceptance-4` | A body altered after signing is the verification error |
| `f17-acceptance-5` | `unsafe_unwrap(body)`, with no headers, gives the event |
| `f17-missing-header` | A missing `webhook-id` header is the verification error (OD-34) |
| `f17-utf8-key` | A non-ASCII key without the prefix verifies as its UTF-8 bytes on `unwrap_raw` |
| `f17-unknown-event` | An undeclared `type` (`card.deleted`) still parses, as the union is open (F19) |
| `f17-no-key` | No key anywhere is a `client` error whose message names `CONFORMANCE_WEBHOOK_SECRET` |
| `f17-no-headers` | A verified call with a body and no headers at all throws before parsing (OD-34, appended after review) |
| `f17-wrong-key` | A signature made under a different key is the verification error (appended after review) |

- **The verification error's neutral key.** The TypeScript driver now reports `standardwebhooks`'
  `WebhookVerificationError` as kind `client` with `errorClass: webhook_verification`, from the same key table
  as the status keys of M2a client task 31 (task 74 keys client errors too). A missing key, a plain `Error`, has no
  key.
- **Acceptance 5's other half**, "only the unverified method is generated", is task 80's writer test (`unsafe_unwrap
  has one parameter`): one config method writes one method (OD-33), so a scenario cannot add to it.
- **Still UNCONFIRMED:** the harness signs a `whsec_` key as base64 and any other key as UTF-8 bytes (task 66), so
  the scenarios write base64 keys with their prefix.

**Status note, 2026-11-07 (M2b close, part 1 of task 86).** Built and merged on the M2b branch at `ecb537d`: the webhook
unwrap model (task 79), the TypeScript writer with `standardwebhooks` as a conditional dependency (task 80, OD-33,
OD-34) and the eleven `webhooks` scenarios (task 81, with the `webhook_verification` key from the driver's one key
table), which cover acceptance 1 to 5. Still owed:
- The `headers` type is `Record<string, string>`; widening it has no owner, and the Standard Webhooks test vector
  vendored from memory is unfetched (UNCONFIRMED, no owner). Both are recorded in
  [pending work](../05-roadmap/pending-work-m2b-close.md).
- A `concurrent` call with an expected `missing` cannot load; scenarios use `await` only (parked).
- The runtime-matrix rerun is owed to task 87. The index status stays `specified` until then.

**Status note, 2026-11-07 (M2b close, part 2 of task 86).** The index status moves from `specified` to `built`: acceptance 1 to 5 pass in the task 87 proof run, and under ruling M74 the open items listed above are not Must-dos of this page.

---

**Depends on:** [F1](f01-openapi-ingestion.md), [F6](f06-resources-and-methods.md), [F7](f07-models-and-naming.md),
[F10](f10-client-and-environments.md), [F16](f16-errors.md)
**Applies:** [P6, P7, P10](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
