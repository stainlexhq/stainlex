---
title: Kotlin target
sources:
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/sdks/kotlin/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/reference/editions/
  - https://www.stainless.com/docs/design/kotlin-and-java/
  - https://www.stainless.com/docs/sdks/configure/client/
  - https://www.stainless.com/docs/sdks/configure/streaming/
  - https://www.stainless.com/changelog/java-kotlin-general-availability
retrieved: 2026-10-28
---

# Kotlin target

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records what the Stainless `kotlin` target did, so stainlex's
[F25](../../02-spec/f25-kotlin.md) can match it. It shares almost everything with the
[Java target](java.md); this page lists only what differs plus the full key table.

**Sources** (all retrieved 2026-10-28):

| Key | URL |
|---|---|
| [KT] | https://www.stainless.com/docs/sdks/kotlin/ |
| [R] | https://www.stainless.com/docs/reference/config/ (Kotlin section) |
| [SCH] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (config JSON schema, Wayback capture of 2026-05-17; the live URL returns HTTP 522), retrieved 2026-10-28 |
| [E] | https://www.stainless.com/docs/reference/editions/ |
| [KJ] | https://www.stainless.com/docs/design/kotlin-and-java/ |
| [C] | https://www.stainless.com/docs/sdks/configure/client/ |
| [S] | https://www.stainless.com/docs/sdks/configure/streaming/ |
| [GA] | https://www.stainless.com/changelog/java-kotlin-general-availability |
| [raw 02] | [raw evidence 02](../../99-method/raw/02-sdk-runtime-and-targets.md) (lithic-kotlin README) |

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

---

## Maturity

- **Fully supported**; GA announced **2025-03-07** together with Java [KT], [GA].
- Showcase repos: dodopayments-kotlin, lithic-kotlin, modern-treasury-kotlin, finch-api-kotlin (the
  docs list mirrors Java's with Kotlin repos) [KT].

## Why a separate SDK from Java

Stainless generates two SDKs because one surface cannot be idiomatic for both languages [KJ]:

| Concern | Java SDK | Kotlin SDK |
|---|---|---|
| Nullable schema | `Optional<T>` | Kotlin nullable type `T?` |
| Lazy iteration (pagination) | `Stream` | `Sequence` |
| Async | `CompletableFuture` | `suspend` functions (with `Flow` for paging per [raw 02]) |

## Supported runtime versions

- Not stated by the docs [KT]. Shares the Java SDK's Jackson ≥ 2.13.4 dependency floor [GA].
  Minimum Kotlin and JVM versions are **UNCONFIRMED**.

## Language-specific API shape

Same as [Java](java.md) unless noted: immutable models with builders, `JsonField`-style field wrappers,
lazy response validation, OkHttp default transport with a pluggable `HttpClient`, `withRawResponse()`,
`putAdditional*` extras, `RequestOptions`, `logLevel()`, and the same error classes [raw 02], [GA].

- **Nullability** is expressed with Kotlin nullable types rather than `Optional` [KJ].
- **Async** uses coroutines (`suspend`) [KJ].
- **Pagination** iterates lazily as a `Sequence` [KJ].
- **Streaming.** The streaming guide shows `createStreaming(params)` consumed inside `use { ... }` and read
  through `stream()` [S]. raw 02 had marked Kotlin streaming exposure UNCONFIRMED; this example resolves
  the call shape, but whether a `Flow`-based variant also exists is **UNCONFIRMED**.
- **Platform headers.** `X-Stainless-Kotlin-Version`, `X-Stainless-OS-Version` [C].
- Alias models are unsupported for Java and Kotlin (`Java/UnsupportedAliasModel`) — see
  [diagnostics catalogue](../diagnostics-catalogue.md).
- Shared behaviour: [SDK runtime features](../sdk-runtime-features.md).

## Editions

| Edition | Change |
|---|---|
| `kotlin.2025-10-08` | Initial edition; used when the target has no `edition` [KT] |

The top-level `edition` does not cascade into this target [E]. See [editions](../editions.md).

## `targets.kotlin` keys

Source for every row: [R], unless stated. The key set is identical to Java's.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.kotlin.reverse_domain` | string (required) | — | Package root, e.g. `com.example.api` |
| `targets.kotlin.edition` | `kotlin.2025-10-08` \| string | oldest | Target edition |
| `targets.kotlin.readme_title` | string | — | README heading |
| `targets.kotlin.production_repo` | string \| null | — | Linked production repo, optional `#branch` |
| `targets.kotlin.screencast` | string | — | README screencast URL |
| `targets.kotlin.skip` | boolean | false | Skip this target |
| `targets.kotlin.keep_files` | string[] | — | Paths codegen must not delete |
| `targets.kotlin.publish.maven` | boolean \| object (required) | — | Publish to Maven Central |
| `targets.kotlin.publish.maven.group_id` | string | `reverse_domain` | Maven groupId |
| `targets.kotlin.publish.maven.artifact_id` | string | documented as `<organization.name>-java` (text copied from Java; **UNCONFIRMED** for Kotlin) | Maven artifactId |
| `targets.kotlin.publish.maven.sonatype_platform` | `portal` \| `ossrh` | `ossrh` [KT] | Sonatype publishing flow |
| `targets.kotlin.publish.maven.sonatype_host` | string | `s01.oss.sonatype.org` [SCH] | Sonatype host override (undescribed) |
| `targets.kotlin.publish.docs` | boolean | `true` [SCH] | Include HTML docs in the JAR |
| `targets.kotlin.publish.proguard` | boolean | `true` [SCH] | Include ProGuard keep rules |
| `targets.kotlin.publish.graalvm_metadata` | boolean | — | Include GraalVM reachability metadata |
| `targets.kotlin.publish.spring_boot_starter` | boolean | — | Also publish a Spring Boot starter |
| `targets.kotlin.publish.github.release_assets` | (string \| {`name`, `path`})[] | — | Extra GitHub Release files |
| `targets.kotlin.publish.release.branch` | string | — | release-please target branch |
| `targets.kotlin.publish.release.prerelease` | boolean | — | Mark releases as pre-releases |
| `targets.kotlin.options.gradle_properties.jvm_min_memory` | string | `2g` | Gradle JVM minimum heap |
| `targets.kotlin.options.gradle_properties.jvm_max_memory` | string | `8g` | Gradle JVM maximum heap |

## Registry and secrets

Identical to Java: Maven Central through Sonatype Central Portal or OSSRH, with secrets
`SONATYPE_USERNAME`, `SONATYPE_PASSWORD`, `GPG_SIGNING_KEY`, `GPG_SIGNING_PASSWORD` [KT]. Steps are on the
[Java page](java.md#registry-and-secrets); shared mechanics on [repo and release](../repo-and-release.md).

## Stainlex owner

- [F25 Kotlin target](../../02-spec/f25-kotlin.md); sibling [F24 Java](../../02-spec/f24-java.md);
  publishing [F39](../../02-spec/f39-publishing.md).
- Keys: [config reference — targets](../config-reference-targets.md); editions: [editions](../editions.md);
  shared runtime: [SDK runtime features](../sdk-runtime-features.md).

## Open items

- **UNCONFIRMED:** Kotlin/JVM version floors; default `artifact_id` suffix for Kotlin; whether streaming
  also offers a `Flow`; `sonatype_host` semantics.
