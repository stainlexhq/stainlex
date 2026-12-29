---
title: Java target
sources:
  - https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json
  - https://www.stainless.com/docs/sdks/java/
  - https://www.stainless.com/docs/reference/config/
  - https://www.stainless.com/docs/reference/editions/
  - https://www.stainless.com/docs/design/kotlin-and-java/
  - https://www.stainless.com/docs/sdks/configure/client/
  - https://www.stainless.com/docs/sdks/configure/streaming/
  - https://www.stainless.com/docs/reference/diagnostics/
  - https://www.stainless.com/changelog/java-kotlin-general-availability
  - https://www.stainless.com/changelog/staging-maven-repos-for-java-builds
retrieved: 2026-10-28
---

# Java target

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records what the Stainless `java` target did, so stainlex's
[F24](../../02-spec/f24-java.md) can match it. Its sibling is the [Kotlin target](kotlin.md).

**Sources** (all retrieved 2026-10-28):

| Key | URL |
|---|---|
| [JV] | https://www.stainless.com/docs/sdks/java/ |
| [R] | https://www.stainless.com/docs/reference/config/ (Java section) |
| [SCH] | https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (config JSON schema, Wayback capture of 2026-05-17; the live URL returns HTTP 522), retrieved 2026-10-28 |
| [E] | https://www.stainless.com/docs/reference/editions/ |
| [KJ] | https://www.stainless.com/docs/design/kotlin-and-java/ |
| [C] | https://www.stainless.com/docs/sdks/configure/client/ |
| [S] | https://www.stainless.com/docs/sdks/configure/streaming/ |
| [D] | https://www.stainless.com/docs/reference/diagnostics/ |
| [GA] | https://www.stainless.com/changelog/java-kotlin-general-availability |
| [MV] | https://www.stainless.com/changelog/staging-maven-repos-for-java-builds |
| [raw 02] | [raw evidence 02](../../99-method/raw/02-sdk-runtime-and-targets.md) (openai-java, lithic-java READMEs) |

Archive copies are at `https://web.archive.org/web/2026*/<url>`.

---

## Maturity

- **Fully supported**; general availability announced **2025-03-07** together with Kotlin [JV], [GA].
  (Raw 02 recorded "May 2025"; the GA changelog entry dates it March 2025.)
- Showcase repos: openai-java, hiddenlayer-sdk-java, lithic-java, modern-treasury-java [JV].
- Since 2026-02-18 every successful Java build also produced a hosted staging Maven repository for early
  testing, matching the npm/PyPI preview packages [MV]. Hosted; no stainlex equivalent beyond local
  artefacts ([P8](../../01-principles/principles.md)).

## Supported runtime versions

- Java 8+ observed in generated READMEs [raw 02]; automatic cleanup of unreachable resources such as the
  HTTP client needs Java 9+ [GA].
- Jackson 2.13.4 or later [GA].
- The Java SDK is **implemented in Kotlin** to share code (including custom code) with the Kotlin SDK;
  custom Java code goes in a `java/` directory beside `kotlin/` [KJ].

## Language-specific API shape

- **Client.** Built from a builder, e.g. an `...OkHttpClient` under `<reverse_domain>.client.okhttp`
  (OkHttp is the default transport); a `-core` artifact plus a pluggable `HttpClient` interface allow
  other transports [R], [raw 02].
- **Models.** Immutable classes with builders; helper builder methods for lists and union members [GA],
  [raw 02].
- **Nullable vs omitted.** Nullable schemas surface as `java.util.Optional`; fields are wrapped in
  `JsonField` / `JsonValue` / `JsonMissing` so absent, null and unknown values stay distinguishable;
  unknown properties via `_additionalProperties()` [KJ], [raw 02].
- **Validation.** Responses validate lazily on property access; `validate()` or `responseValidation(true)`
  opt in to eager checks [raw 02].
- **Errors.** Status-specific exceptions (BadRequest, Unauthorized, PermissionDenied, NotFound,
  UnprocessableEntity, RateLimit, InternalServer, unexpected status) plus `IoException`,
  `RetryableException` and `InvalidDataException` [raw 02].
- **Async.** `.async()` returns a client whose methods return `CompletableFuture` [KJ], [raw 02].
- **Pagination.** Lazy iterables exposed as `java.util.stream.Stream` [KJ], [raw 02].
- **Streaming.** `createStreaming(params)` returns a closeable `StreamResponse` whose `stream()` yields
  events; SSE and JSONL supported [S], [GA].
- **Raw responses.** `withRawResponse()` [raw 02], [GA].
- **Undocumented requests.** `putAdditional*` builder methods for extra body/query/header values
  [raw 02].
- **Per-call options.** A `RequestOptions` argument (retries, timeout, headers) [raw 02].
- **Uploads and downloads.** Multipart fields accept `byte[]`, `InputStream` or `Path` and stream without
  buffering; binary responses return a streamable body [GA].
- **Logging.** `logLevel()` [raw 02].
- **Platform headers.** Adds `X-Stainless-Kotlin-Version` and `X-Stainless-OS-Version` [C].
- **Unsupported.** Alias models (`type: alias`) cannot be generated for Java/Kotlin
  (`Java/UnsupportedAliasModel`) [D].
- Shared behaviour: [SDK runtime features](../sdk-runtime-features.md).

## Editions

| Edition | Change |
|---|---|
| `java.2025-10-08` | Initial edition; used when the target has no `edition` [JV] |

The top-level `edition` does not cascade into this target [E]. See [editions](../editions.md).

## `targets.java` keys

Source for every row: [R], unless stated.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `targets.java.reverse_domain` | string (required) | — | Package root, e.g. `com.example.api` |
| `targets.java.edition` | `java.2025-10-08` \| string | oldest | Target edition |
| `targets.java.readme_title` | string | — | README heading |
| `targets.java.production_repo` | string \| null | — | Linked production repo, optional `#branch` |
| `targets.java.screencast` | string | — | README screencast URL |
| `targets.java.skip` | boolean | false | Skip this target |
| `targets.java.keep_files` | string[] | — | Paths codegen must not delete |
| `targets.java.publish.maven` | boolean \| object (required) | — | Publish to Maven Central |
| `targets.java.publish.maven.group_id` | string | `reverse_domain` | Maven groupId |
| `targets.java.publish.maven.artifact_id` | string | `<organization.name>-java` | Maven artifactId |
| `targets.java.publish.maven.sonatype_platform` | `portal` \| `ossrh` | `ossrh` [JV] | Sonatype flow; new publishers should use `portal` |
| `targets.java.publish.maven.sonatype_host` | string | `s01.oss.sonatype.org` [SCH] | Sonatype host override (undescribed) |
| `targets.java.publish.docs` | boolean | `true` [SCH] | Include generated HTML docs in the published JAR |
| `targets.java.publish.proguard` | boolean | `true` [SCH] | Include ProGuard keep rules in the JAR |
| `targets.java.publish.graalvm_metadata` | boolean | — | Include GraalVM reachability metadata in the JAR |
| `targets.java.publish.spring_boot_starter` | boolean | — | Also generate and publish a Spring Boot starter artifact |
| `targets.java.publish.github.release_assets` | (string \| {`name`, `path`})[] | — | Extra GitHub Release files |
| `targets.java.publish.release.branch` | string | — | release-please target branch |
| `targets.java.publish.release.prerelease` | boolean | — | Mark releases as pre-releases |
| `targets.java.options.gradle_properties.jvm_min_memory` | string | `2g` | Gradle JVM minimum heap (`8g`, `8192m` style) |
| `targets.java.options.gradle_properties.jvm_max_memory` | string | `8g` | Gradle JVM maximum heap |

Diagnostics specific to Java include `Java/NameIsReserved`, `Java/NestedAndParentClassNamesConflict`,
`Java/NameNotAllowed`, `Java/SchemaUnionDiscriminatorMissing`, `Java/CollapsedUnionHasRedundantModel`,
`Java/UnsupportedAliasModel` [D]; see the [diagnostics catalogue](../diagnostics-catalogue.md).

## Registry and secrets

Maven Central via Sonatype [JV]:

1. Choose the flow: Central Portal (`sonatype_platform: portal`, recommended for new publishers) or legacy
   OSSRH (the default, kept for backward compatibility).
2. Register a namespace equal to the reverse-DNS form of a domain you own, and prove ownership with a DNS
   TXT record (Portal: the verification key; OSSRH: the JIRA ticket ID).
3. Generate a GPG key pair, publish the public key to a keyserver.
4. Add repository secrets `SONATYPE_USERNAME`, `SONATYPE_PASSWORD` (account password for OSSRH, user
   token for Portal), `GPG_SIGNING_KEY` (armored private key) and `GPG_SIGNING_PASSWORD`.

The Kotlin target uses the same process [JV]. Shared mechanics: [repo and release](../repo-and-release.md).

## Stainlex owner

- [F24 Java target](../../02-spec/f24-java.md); sibling [F25 Kotlin](../../02-spec/f25-kotlin.md);
  publishing [F39](../../02-spec/f39-publishing.md).
- Keys: [config reference — targets](../config-reference-targets.md); editions: [editions](../editions.md);
  shared runtime: [SDK runtime features](../sdk-runtime-features.md).

## Open items

- **UNCONFIRMED:** what `sonatype_host` changes; the generator's default Java floor (8+ observed only);
  default values of `docs`, `proguard`, `graalvm_metadata`, `spring_boot_starter`.
