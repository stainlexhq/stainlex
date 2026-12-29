---
id: F28
title: C# target
status: specified
area: target
phase: 5
depends_on: [F3, F10, F11, F12, F13, F14, F15, F16, F17, F18, F19, F20, F34, F35, F39]
stainless_keys: [targets.csharp, targets.csharp.package_name, targets.csharp.strong_name, targets.csharp.strong_name.originator_key, targets.csharp.strong_name.public_key, targets.csharp.options.language_version, targets.csharp.options.dotnetStandardTests]
---

# F28 — C# target

**Area: target · Phase 4 · Stainless parity: partial (several runtime behaviours UNCONFIRMED)**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature is the C# target writer: it turns the SDK model into a NuGet package of records and services,
`Task`-based throughout with `CancellationToken` support, using `System.Text.Json` and an injectable
`HttpClient` ([P4](../01-principles/principles.md)). Stainless's C# generator went GA in January 2026
([C# GA](https://www.stainless.com/changelog/c-sdk-generator-is-generally-available/)), and its runtime
behaviour is the least verified of any SDK target.

**Must do**
- **Supported .NET.** Target .NET Standard 2.0, as Stainless documented, plus a modern .NET target;
  observed `TargetFrameworks` are `net8.0;netstandard2.0`
  ([courier-csharp](https://github.com/trycourier/courier-csharp)) and `net8.0;net9.0;netstandard2.0`
  ([anthropic-sdk-csharp](https://github.com/anthropics/anthropic-sdk-csharp)).
- **C# language version.** `options.language_version` is `"10"` or `"12"`. Its default is
  **UNCONFIRMED**; observed output uses 12. Nullable reference types are enabled.
- **.NET Framework tests.** `options.dotnetStandardTests: true` also runs the unit tests on .NET Framework
  4.6.2 ([config reference](https://www.stainless.com/docs/reference/config/)).
- **Strong naming.** `strong_name.originator_key` (a base64 `.snk`) and `strong_name.public_key` sign the
  assembly. Stainless's docs note strong naming is not a security feature
  ([C# docs](https://www.stainless.com/docs/sdks/csharp/)).
- **Package layout**, matching courier-csharp:
  - `<Pkg>.sln`, `src/Directory.Build.props`.
  - `src/<Pkg>/`: `<Name>Client.cs`, `I<Name>Client.cs`, `Core/` (options, HTTP request and response,
    pages, model base, enums, binary content, multipart, SSE/JSONL when used), `Exceptions/`,
    `Models/<Resource>/`, `Services/<Resource>/`.
  - `src/<Pkg>.Tests/` with xUnit. Runtime dependencies are Microsoft packages only.
- **Idioms.**
  - `new XClient()` reads `<PREFIX>_API_KEY` and `<PREFIX>_BASE_URL`, or use an object initialiser.
  - `client.WithOptions(o => o with { Timeout = ..., MaxRetries = ... })` returns a copy sharing the
    `HttpClient`.
  - Params and models are records backed by raw JSON; unset properties are absent. Validation is lazy:
    `InvalidDataException` on access, or `.Validate()` / `ResponseValidation = true` up front.
  - Every call is `async` with a `CancellationToken` and uses `ConfigureAwait(false)`.
- **Package id.** `package_name` (required) is both the root namespace and the NuGet id.

**Runtime features in C#**

| Feature | How it surfaces |
|---|---|
| [F10](f10-client-and-environments.md) Client and environments | `ClientOptions` record; `BaseUrl`; environment variables; `<PREFIX>_CUSTOM_HEADERS` adds default headers |
| [F11](f11-authentication.md) Authentication | `ApiKey`-style properties defaulting to environment variables |
| [F12](f12-retries-timeouts-idempotency.md) Retries, timeouts, idempotency | `MaxRetries` (2) and `Timeout` (1 minute, per attempt); retries on I/O errors, 408, 409, 429, ≥500 with `Retry-After(-Ms)` 0–60 s, else `min(0.5·2^(n−1), 8)` s with jitter |
| [F13](f13-pagination.md) Pagination | `IPage<T>` with `Items`, `HasNext()`, `Next()`; `page.Paginate()` returns `IAsyncEnumerable<T>` |
| [F14](f14-streaming-and-websockets.md) Streaming | Methods suffixed `Streaming` return `IAsyncEnumerable<T>` for `await foreach`; errors after a 200 raise an SSE exception |
| [F15](f15-file-uploads.md) Uploads | `BinaryContent` with implicit conversion from `Stream` and `byte[]` |
| [F16](f16-errors.md) Errors | `<X>Exception` → `<X>ApiException` → `<X>4xxException` subclasses (BadRequest, Unauthorized, Forbidden, NotFound, UnprocessableEntity, RateLimit), `<X>5xxException`, `<X>UnexpectedStatusCodeException`; plus `<X>IOException`, `<X>InvalidDataException`, `<X>SseException` |
| [F17](f17-webhooks.md) Webhooks | **UNCONFIRMED**: no unwrap method observed. Stainlex emits one per the contract, named from config |
| [F18](f18-escape-hatches.md) Escape hatches | `client.WithRawResponse.<Service>.<Method>()` returns `HttpResponse<T>`; custom `HttpClient`; `<PREFIX>_LOG=debug`. The undocumented-request mechanism is **UNCONFIRMED** |
| [F19](f19-serialisation-and-presence.md) Serialisation | Absent vs explicit null in the backing JSON; exact semantics **UNCONFIRMED** |

**Stainless behaviour honoured**
- `package_name`, `strong_name.*`, `options.language_version`, `options.dotnetStandardTests` as above
  ([C# docs](https://www.stainless.com/docs/sdks/csharp/)).
- NuGet publishing (`publish.nuget`, `NUGET_API_KEY`) is owned by [F39](f39-publishing.md).
- References: [C# target](../03-stainless-reference/targets/csharp.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — targets](../04-migration/key-mapping-targets.md).

**Known divergences** — the [F20 divergence table](f20-target-contract.md) records:
- **Timeout retry varied by generator vintage** (courier-csharp does not retry a timeout;
  anthropic-sdk-csharp does). Which is canonical is **UNCONFIRMED**. Stainlex follows the contract
  (retried) and records the difference in the migration report for SDKs whose last build did not.
- No 409 exception subclass (shape difference; 409 surfaces through the 4xx type).

**Out of scope**
- A dependency-injection extension (`IServiceCollection`); none was observed (**UNCONFIRMED**).

**Evidence**
- https://www.stainless.com/docs/sdks/csharp/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/changelog/c-sdk-generator-is-generally-available/, retrieved 2026-10-28.
- https://github.com/trycourier/courier-csharp, retrieved 2026-10-28.
- https://github.com/anthropics/anthropic-sdk-csharp, retrieved 2026-10-28.
- https://github.com/ArcadeAI/arcade-dotnet (old beta), retrieved 2026-10-28.
- Notes: [raw 06 §8](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 02 §2](../99-method/raw/02-sdk-runtime-and-targets.md).

**Acceptance**
1. The generated package passes the [F20](f20-target-contract.md) conformance suite on .NET 8 and on
   .NET Framework 4.6.2 via .NET Standard 2.0.
2. **Structural parity** with courier-csharp: the same project layout, `ClientOptions` and `WithOptions`,
   exception class names, `Paginate()`, `WithRawResponse`, and the `Streaming` method suffix.
3. The output-parity check ([output parity](../04-migration/output-parity.md)) passes against the last
   Stainless build of a migrated C# SDK.
4. With `strong_name` set, the built assembly is signed with the given public key.
5. The project builds with `TreatWarningsAsErrors` and nullable warnings enabled.

---

**Depends on:** [F3](f03-editions.md), [F10](f10-client-and-environments.md), [F11](f11-authentication.md),
[F12](f12-retries-timeouts-idempotency.md), [F13](f13-pagination.md), [F14](f14-streaming-and-websockets.md),
[F15](f15-file-uploads.md), [F16](f16-errors.md), [F17](f17-webhooks.md), [F18](f18-escape-hatches.md),
[F19](f19-serialisation-and-presence.md), [F20](f20-target-contract.md),
[F34](f34-readme-and-repo-scaffolding.md), [F35](f35-tests-and-mock-server.md), [F39](f39-publishing.md)
**Applies:** [P2, P4, P7](../01-principles/principles.md) · **Catalogue:** [all features](index.md)
