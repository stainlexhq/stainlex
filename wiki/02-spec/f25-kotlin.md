---
id: F25
title: Kotlin target
status: specified
area: target
phase: 5
depends_on: [F3, F10, F11, F12, F13, F14, F15, F16, F17, F18, F19, F20, F24, F34, F35, F39]
stainless_keys: [targets.kotlin, targets.kotlin.reverse_domain, targets.kotlin.publish.docs, targets.kotlin.publish.proguard, targets.kotlin.publish.graalvm_metadata, targets.kotlin.publish.spring_boot_starter, targets.kotlin.options.gradle_properties, targets.kotlin.options.gradle_properties.jvm_min_memory, targets.kotlin.options.gradle_properties.jvm_max_memory]
---

# F25 — Kotlin target

**Area: target · Phase 4 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is the Kotlin target writer: it produces the same multi-module Gradle shape as the
[Java target](f24-java.md), with a Kotlin-native surface — nullable types instead of `Optional`,
`suspend` functions for the async client, `Sequence` and `Flow` for paging
([P4](../01-principles/principles.md)).

**Must do**
- **Supported versions.** Target JVM 1.8 with Kotlin language and API version 1.8, built with a modern
  JDK toolchain and `kotlinx-coroutines-core`, as observed in
  [lithic-kotlin](https://github.com/lithic-com/lithic-kotlin). Stainless did not document a minimum
  (**UNCONFIRMED** beyond observation).
- **Shared JVM core.** The configuration keys are identical to Java's
  ([config reference](https://www.stainless.com/docs/reference/config/)). Stainlex may share one JVM
  code model with F24 ([D12](../06-decisions/decision-log.md)); the surfaces still differ as below.
- **Module layout**, matching lithic-kotlin: `<n>-kotlin` (umbrella), `<n>-kotlin-core`,
  `<n>-kotlin-client-okhttp`, `<n>-kotlin-example`, `<n>-kotlin-lib` (custom code),
  `<n>-kotlin-proguard-test`, plus the Spring Boot starter when enabled.
- **Idioms.**
  - Same builder, `fromEnv()` and `withOptions { it.maxRetries(3) }` shapes as Java, with lambdas.
  - Optional fields are nullable Kotlin types; `JsonField` / `JsonMissing` are as in Java.
  - `client.async()` exposes `suspend` functions, not `CompletableFuture`.
  - Sync `autoPager()` returns a `Sequence<T>`; async `autoPager()` returns a `Flow<T>`.
- **Streaming (source-read, not documented).** The sync client's `xStreaming(...)` returns a
  `StreamResponse<T>` that is `AutoCloseable`, exposes `asSequence()`, and is annotated
  `@MustBeClosed`; a stream the caller forgets is closed when it becomes unreachable. The raw variant
  returns `HttpResponseFor<StreamResponse<T>>` ([lithic-kotlin](https://github.com/lithic-com/lithic-kotlin)).
  **Observed in three repos, undocumented:** the Kotlin async client generates no streaming methods,
  and no `Flow`-based stream type exists ([dedalus-kotlin](https://github.com/dedalus-labs/dedalus-kotlin),
  [llama-stack-client-kotlin](https://github.com/ogx-ai/llama-stack-client-kotlin)).
- **Publish extras and Gradle memory** behave exactly as in [F24](f24-java.md).

**Runtime features in Kotlin**

| Feature | How it surfaces |
|---|---|
| [F10](f10-client-and-environments.md) Client and environments | Builder or `fromEnv()`; environment methods on the builder |
| [F11](f11-authentication.md) Authentication | Builder methods read from env or system properties |
| [F12](f12-retries-timeouts-idempotency.md) Retries, timeouts, idempotency | `maxRetries`, `timeout` (default 1 minute) on client or `RequestOptions` |
| [F13](f13-pagination.md) Pagination | `autoPager()` → `Sequence` (sync) or `Flow` (async); `hasNextPage()`, `nextPage()` |
| [F14](f14-streaming-and-websockets.md) Streaming | Sync `StreamResponse<T>` with `use { it.asSequence() }`; async: none under Stainless-defined editions (see divergences) |
| [F15](f15-file-uploads.md) Uploads | `Path`, `InputStream`, `ByteArray`, `MultipartField` |
| [F16](f16-errors.md) Errors | Same unchecked exception tree as Java |
| [F17](f17-webhooks.md) Webhooks | `client.webhooks().unwrap(...)` or the configured names |
| [F18](f18-escape-hatches.md) Escape hatches | `withRawResponse()`, `putAdditional*`, custom `HttpClient`, `logLevel` and `<PREFIX>_LOG` |
| [F19](f19-serialisation-and-presence.md) Serialisation | Nullable types plus `JsonField`, `JsonMissing`; open enums |

**Stainless behaviour honoured**
- `targets.kotlin.reverse_domain` (required), the publish extras (`docs`, `proguard`, `graalvm_metadata`,
  `spring_boot_starter`) and `options.gradle_properties.{jvm_min_memory, jvm_max_memory}` (2g / 8g), key
  for key as in Java ([Kotlin docs](https://www.stainless.com/docs/sdks/kotlin/)). The same placement
  caveat applies: stainlex reads the extras under `publish` (**UNCONFIRMED** placement).
- Maven coordinates and credentials (`publish.maven.*`) are owned by [F39](f39-publishing.md).
- References: [Kotlin target](../03-stainless-reference/targets/kotlin.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).

**Known divergences** — the [F20 divergence table](f20-target-contract.md) records:
- **No async streaming methods.** Reproduced under every Stainless-defined Kotlin edition (today only
  `kotlin.2025-10-08`); a stainlex-defined Kotlin edition adds `suspend`-friendly streaming (for
  example a `Flow<T>`) as the contract behaviour ([F3](f03-editions.md)). The new method shape is a stainlex design, specified when that edition is
  defined.
- No dedicated 409 exception class (shape difference).

**Out of scope**
- Kotlin Multiplatform. Every observed Stainless Kotlin SDK is JVM-only.

**Evidence**
- https://www.stainless.com/docs/sdks/kotlin/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/changelog/products/kotlin, retrieved 2026-10-28.
- https://github.com/lithic-com/lithic-kotlin, retrieved 2026-10-28.
- https://github.com/dedalus-labs/dedalus-kotlin, retrieved 2026-10-28.
- https://github.com/ogx-ai/llama-stack-client-kotlin, retrieved 2026-10-28.
- Notes: [raw 06 §5](../99-method/raw/06-spec-targets-workflow-research.md).

**Acceptance**
1. The generated SDK passes the [F20](f20-target-contract.md) conformance suite, with the async-streaming
   scenarios accepted as a declared exception under Stainless-defined Kotlin editions only.
2. **Structural parity** with lithic-kotlin: the same module names, `Sequence`/`Flow` pagers,
   `StreamResponse<T>` with `asSequence()` and `@MustBeClosed`, and the same exception class names.
3. The output-parity check ([output parity](../04-migration/output-parity.md)) passes against the last
   Stainless build of a migrated Kotlin SDK.
4. A stream that is opened and dropped without `close()` releases its connection once garbage-collected.

---

**Depends on:** [F3](f03-editions.md), [F10](f10-client-and-environments.md), [F11](f11-authentication.md),
[F12](f12-retries-timeouts-idempotency.md), [F13](f13-pagination.md), [F14](f14-streaming-and-websockets.md),
[F15](f15-file-uploads.md), [F16](f16-errors.md), [F17](f17-webhooks.md), [F18](f18-escape-hatches.md),
[F19](f19-serialisation-and-presence.md), [F20](f20-target-contract.md), [F24](f24-java.md),
[F34](f34-readme-and-repo-scaffolding.md), [F35](f35-tests-and-mock-server.md), [F39](f39-publishing.md)
**Applies:** [P2, P4, P7, P9](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
