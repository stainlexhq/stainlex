---
id: F24
title: Java target
status: specified
area: target
phase: 5
depends_on: [F3, F10, F11, F12, F13, F14, F15, F16, F17, F18, F19, F20, F34, F35, F39]
stainless_keys: [targets.java, targets.java.reverse_domain, targets.java.publish.docs, targets.java.publish.proguard, targets.java.publish.graalvm_metadata, targets.java.publish.spring_boot_starter, targets.java.options.gradle_properties, targets.java.options.gradle_properties.jvm_min_memory, targets.java.options.gradle_properties.jvm_max_memory]
---

# F24 — Java target

**Area: target · Phase 4 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is the Java target writer: it turns the SDK model into a multi-module Gradle project with
immutable builders, a synchronous and a `CompletableFuture`-based client, and a pluggable HTTP layer
defaulting to OkHttp ([P4](../01-principles/principles.md)).

**Must do**
- **Supported Java.** Emit bytecode for **Java 8** (`release=8`), built with a modern JDK toolchain, as
  every observed Stainless Java SDK does ([lithic-java](https://github.com/lithic-com/lithic-java)).
  Stainless did not document a generator minimum (**UNCONFIRMED** beyond observation).
- **Jackson.** Depend on Jackson with a compatibility floor of 2.13.4 and a runtime check that fails
  fast on an older version; the check can be disabled by the caller.
- **Implementation language.** Stainless wrote its Java SDKs' sources in Kotlin, compiled to a
  Java-friendly API. Stainlex may do the same and share one JVM target writer core with
  [F25](f25-kotlin.md); target writers use a typed code model plus static runtime files ([D12](../06-decisions/decision-log.md)). The public
  surface must be Java-idiomatic either way.
- **Module layout**, matching lithic-java (`<n>` is the artifact prefix):
  - `<n>-java` (umbrella, no code), `<n>-java-core` (all logic, no OkHttp; ships ProGuard rules and
    GraalVM metadata), `<n>-java-client-okhttp` (`XOkHttpClient`, `XOkHttpClientAsync`),
    `<n>-java-example`, `<n>-java-lib` (custom code), `<n>-java-proguard-test`.
  - `<n>-java-spring-boot-starter` when `publish.spring_boot_starter` is set.
  - `buildSrc/` convention plugins; `settings.gradle.kts` includes every directory with the prefix.
- **Idioms.**
  - `XOkHttpClient.fromEnv()` (system properties override environment variables) or
    `.builder()...build()`; `client.withOptions(o -> ...)` shares the connection pool.
  - Params are immutable `XParams.builder()...build()` objects.
  - Optional response fields return `Optional<T>`; `_field()` returns a `JsonField` that can be missing,
    null or present; unknown fields are in `_additionalProperties()`.
  - Responses validate lazily on access; `.validate()` or `responseValidation(true)` validates up front.
  - All exceptions are unchecked.
- **Publish extras** (all booleans): `publish.docs` (HTML docs in the published jar), `publish.proguard`,
  `publish.graalvm_metadata`, `publish.spring_boot_starter`
  ([Java docs](https://www.stainless.com/docs/sdks/java/), [Kotlin changelog](https://www.stainless.com/changelog/products/kotlin)).
- **Gradle memory.** `options.gradle_properties.jvm_min_memory` (default 2g) and `jvm_max_memory`
  (default 8g) are written to `gradle.properties`.

**Runtime features in Java**

| Feature | How it surfaces |
|---|---|
| [F10](f10-client-and-environments.md) Client and environments | Builder or `fromEnv()`; `.sandbox()` style environment methods; `baseUrl` |
| [F11](f11-authentication.md) Authentication | Builder methods such as `.apiKey(...)`, read from env or system properties |
| [F12](f12-retries-timeouts-idempotency.md) Retries, timeouts, idempotency | `.maxRetries(n)`, `.timeout(Duration)` (default 1 minute) on client or `RequestOptions` |
| [F13](f13-pagination.md) Pagination | `page.autoPager()` (an `Iterable`, with `.stream()`); `hasNextPage()`, `nextPage()`; async `autoPager().subscribe(...)` |
| [F14](f14-streaming-and-websockets.md) Streaming | `xStreaming(params)` returns closeable `StreamResponse<T>`; async returns `AsyncStreamResponse<T>` with `subscribe`; dual-mode endpoints get `create` and `createStreaming` |
| [F15](f15-file-uploads.md) Uploads | `Path`, `InputStream`, `byte[]`, or `MultipartField` with a filename |
| [F16](f16-errors.md) Errors | `XServiceException` subclasses per status, plus `XIoException`, `XRetryableException`, `XInvalidDataException` |
| [F17](f17-webhooks.md) Webhooks | `client.webhooks().unwrap(...)` or the configured names |
| [F18](f18-escape-hatches.md) Escape hatches | `withRawResponse()` → `HttpResponseFor<T>`; `putAdditionalHeader/QueryParam/BodyProperty`; custom `HttpClient` in `-core`; `.logLevel()` and `<PREFIX>_LOG` |
| [F19](f19-serialisation-and-presence.md) Serialisation | `JsonField`, `JsonValue`, `JsonMissing.of()` to omit; open enums with an unknown value |

**Stainless behaviour honoured**
- `targets.java.reverse_domain` (required) is the package namespace, which is public surface
  ([config reference](https://www.stainless.com/docs/reference/config/)).
- The publish extras and `options.gradle_properties.*` as above.
- Maven Central coordinates and credentials (`publish.maven.*`) are owned by [F39](f39-publishing.md).
- **Placement UNCONFIRMED:** raw 01 lists `docs`, `proguard`, `graalvm_metadata` and
  `spring_boot_starter` beside `maven` without a path; raw 02 and the key mapping place them under
  `publish`. Stainlex reads them under `publish` ([key mapping — targets](../04-migration/key-mapping-targets.md)).
- References: [Java target](../03-stainless-reference/targets/java.md),
  [config reference](../03-stainless-reference/config-reference.md).

**Known divergences** — the [F20 divergence table](f20-target-contract.md) records one shape difference:
no dedicated 409 exception class (the status is reachable on the service exception).

**Out of scope**
- A non-OkHttp default client. Others plug in through the `-core` `HttpClient` interface.

**Evidence**
- https://www.stainless.com/docs/sdks/java/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/changelog/products/kotlin, retrieved 2026-10-28.
- https://www.stainless.com/changelog/java-kotlin-supports-query-param-streaming-discriminators, retrieved 2026-10-28.
- https://github.com/lithic-com/lithic-java, retrieved 2026-10-28.
- https://github.com/openai/openai-java, retrieved 2026-10-28.
- Notes: [raw 06 §5](../99-method/raw/06-spec-targets-workflow-research.md).

**Acceptance**
1. The generated SDK passes the [F20](f20-target-contract.md) conformance suite with the sync and the
   async client on Java 8 and the latest LTS.
2. **Structural parity** with lithic-java: the same module names, `fromEnv()` and builder construction,
   the same exception class names, `autoPager()`, `withRawResponse()`, `RequestOptions`.
3. The output-parity check ([output parity](../04-migration/output-parity.md)) passes against the last
   Stainless build of a migrated Java SDK.
4. The `-proguard-test` module passes with ProGuard enabled when `publish.proguard: true`.
5. With Jackson 2.12 on the classpath, client construction fails with the compatibility error unless the
   check is disabled.

---

**Depends on:** [F3](f03-editions.md), [F10](f10-client-and-environments.md), [F11](f11-authentication.md),
[F12](f12-retries-timeouts-idempotency.md), [F13](f13-pagination.md), [F14](f14-streaming-and-websockets.md),
[F15](f15-file-uploads.md), [F16](f16-errors.md), [F17](f17-webhooks.md), [F18](f18-escape-hatches.md),
[F19](f19-serialisation-and-presence.md), [F20](f20-target-contract.md),
[F34](f34-readme-and-repo-scaffolding.md), [F35](f35-tests-and-mock-server.md), [F39](f39-publishing.md)
**Applies:** [P2, P4, P7](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
