---
id: F27
title: PHP target
status: specified
area: target
phase: 5
depends_on: [F3, F10, F11, F12, F13, F14, F15, F16, F17, F18, F19, F20, F34, F35, F39]
stainless_keys: [targets.php, targets.php.package_name, targets.php.composer_package_name, targets.php.composer_repository_url, targets.php.options]
---

# F27 — PHP target

**Area: target · Phase 4 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is the PHP target writer: it turns the SDK model into a Composer package with named-argument
methods and immutable value objects, which sends requests through any **PSR-18** HTTP client the
user installs ([P4](../01-principles/principles.md)).

**Must do**
- **Supported PHP.** Emit `"php": "^8.1"`, as every observed Stainless PHP SDK declares
  ([dodopayments-php](https://github.com/dodopayments/dodopayments-php),
  [anthropic-sdk-php](https://github.com/anthropics/anthropic-sdk-php)). The docs state no version
  (**UNCONFIRMED** as a generator default).
- **HTTP layer.** Discover a PSR-18 client and PSR-17 request, URI and stream factories through
  `php-http/discovery`. Each can be overridden per client and per request. The SDK bundles no HTTP
  client; the README tells users to install one (Guzzle is the documented suggestion).
- **Package layout**, matching dodopayments-php:
  - `src/Client.php`, `src/RequestOptions.php`, `src/Version.php`.
  - `src/<Resource>/` for models and params; `src/Services/<X>Service.php` and `<X>RawService.php`;
    `src/ServiceContracts/` interfaces; a page class per pagination scheme.
  - `src/Core/` for the base client, file params, type conversion, exceptions and the raw-response and
    streaming implementations.
  - PSR-4 autoloading; tests with Pest/PHPUnit; PHPStan and php-cs-fixer in the scripts.
- **Names.** `package_name` (required) is the root namespace (`acme` → `Acme\Client`).
  `composer_package_name` is the Packagist name (`vendor/package`)
  ([config reference](https://www.stainless.com/docs/reference/config/)).
- **Idioms.**
  - `new Client(apiKey: ..., environment: ..., requestOptions: [...])`.
  - Every method takes named arguments, or a params object, plus `requestOptions:` (an array or a
    `RequestOptions`). A request-level option replaces the client-level value.
  - Value objects build with `X::with(...)` or `->withFoo()`, and implement `ArrayAccess`.
  - An omitted property is unset on the object; reading it returns null.
- **No async.** No asynchronous API was observed in Stainless PHP output (**UNCONFIRMED** that none
  existed); stainlex emits none.

**Runtime features in PHP**

| Feature | How it surfaces |
|---|---|
| [F10](f10-client-and-environments.md) Client and environments | Constructor named arguments; `environment:`; `baseUrl:` |
| [F11](f11-authentication.md) Authentication | Named credential arguments with environment-variable defaults |
| [F12](f12-retries-timeouts-idempotency.md) Retries, timeouts, idempotency | `maxRetries` (2), `initialRetryDelay` (0.5), `maxRetryDelay` (8.0); `timeout` declared but enforced by the PSR-18 transport; idempotency key prefix `stainless-php-retry-` |
| [F13](f13-pagination.md) Pagination | Pages implement `IteratorAggregate`; `getItems()`, `hasNextPage()`, `getNextPage()`, `pagingEachItem()` |
| [F14](f14-streaming-and-websockets.md) Streaming | A separate method with a `Stream` suffix returning an iterable stream that cleans up its resource |
| [F15](f15-file-uploads.md) Uploads | `FileParam::fromResource(...)`, `FileParam::fromString(...)` |
| [F16](f16-errors.md) Errors | Root `<Name>Exception` → `APIException` → `APIConnectionException` (`APITimeoutException`) and `APIStatusException` with 400–429 subclasses incl. 409, plus `InternalServerException` |
| [F17](f17-webhooks.md) Webhooks | `$client->webhooks->unwrap($body, $headers)` and `unsafeUnwrap($body)`, both throwing `WebhookException` |
| [F18](f18-escape-hatches.md) Escape hatches | `$client->x->raw->create(...)` returns a raw response; `$client->request(...)`; `extraHeaders`, `extraQueryParams`, `extraBodyParams`; custom PSR-18 transport |
| [F19](f19-serialisation-and-presence.md) Serialisation | Unset vs explicit null; unknown fields readable as `$model['key']` |

**Stainless behaviour honoured**
- `package_name` and `composer_package_name` as above ([PHP docs](https://www.stainless.com/docs/sdks/php/)).
- Packagist publishing (`publish.packagist`, public repo, `PACKAGIST_USERNAME` and
  `PACKAGIST_SAFE_KEY`) is owned by [F39](f39-publishing.md).
- References: [PHP target](../03-stainless-reference/targets/php.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).
- `composer_repository_url` (the repository URL used by Composer and Packagist) appears only in the
  [machine schema](https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json); it is written to `composer.json`. `options` is an empty object with no documented keys.

**Known divergences** — the [F20 divergence table](f20-target-contract.md) records:
- **Timeout enforced by the transport, not the SDK.** Reproduced and documented in the generated README.
- **Retry bugs in older output** (connection errors not retried, an inverted HTTP-date
  `retry-after` calculation, a 0 s first backoff). These are bugs, so stainlex fixes them in every
  edition and follows the newer behaviour seen in anthropic-sdk-php: retry on no response, honour
  `x-should-retry`, `retry-after-ms` then `retry-after`, exponential backoff with jitter.

**Out of scope**
- Bundling a default HTTP client. PSR-18 discovery is the contract.

**Evidence**
- https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (Stainless's machine config schema, Wayback capture of 2026-05-17), retrieved 2026-10-28.
- https://www.stainless.com/docs/sdks/php/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/changelog/products/php, retrieved 2026-10-28.
- https://github.com/dodopayments/dodopayments-php, retrieved 2026-10-28.
- https://github.com/anthropics/anthropic-sdk-php, retrieved 2026-10-28.
- Notes: [raw 06 §7](../99-method/raw/06-spec-targets-workflow-research.md).

**Acceptance**
1. The generated package passes the [F20](f20-target-contract.md) conformance suite on PHP 8.1 and the
   latest PHP, with two different PSR-18 clients (for example Guzzle and Symfony HttpClient).
2. **Structural parity** with dodopayments-php: the same `src/` layout, service and raw-service classes,
   exception class names, `pagingEachItem()`, and `requestOptions:` keys.
3. The output-parity check ([output parity](../04-migration/output-parity.md)) passes against the last
   Stainless build of a migrated PHP SDK.
4. PHPStan at the configured level reports no errors.

---

**Depends on:** [F3](f03-editions.md), [F10](f10-client-and-environments.md), [F11](f11-authentication.md),
[F12](f12-retries-timeouts-idempotency.md), [F13](f13-pagination.md), [F14](f14-streaming-and-websockets.md),
[F15](f15-file-uploads.md), [F16](f16-errors.md), [F17](f17-webhooks.md), [F18](f18-escape-hatches.md),
[F19](f19-serialisation-and-presence.md), [F20](f20-target-contract.md),
[F34](f34-readme-and-repo-scaffolding.md), [F35](f35-tests-and-mock-server.md), [F39](f39-publishing.md)
**Applies:** [P2, P4, P7](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
