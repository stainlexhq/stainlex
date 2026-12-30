---
id: F36
title: Code samples and docs integrations
status: built
area: artefact
phase: 3
depends_on: [F8, F21, F22, F23, F24, F25, F26, F27, F28, F34]
stainless_keys: [openapi.code_samples, openapi.code_samples.readme, openapi.code_samples.redocly, openapi.code_samples.mintlify, openapi.code_samples.gitbook, openapi.code_samples.x-codeSamples, openapi.code_samples.stainless, openapi.code_sample_languages, x-stainless-snippets, openapi.code_samples.bump.sh]
---

# F36 — Code samples and docs integrations

**Area: artefact · Phase 3 · Stainless parity: full**

Stainlex is an open-source SDK generator that rebuilds Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This feature generates a **usage snippet for every endpoint in every SDK language** and writes
the snippets back into the OpenAPI spec in the format a third-party docs tool expects. API owners who
publish their reference with ReadMe, Mintlify, Redocly, bump.sh or GitBook get SDK examples on every
endpoint page without writing them.

**Must do**
- **Snippet generation.** For each endpoint and each enabled language, generate a short, runnable
  snippet: client construction, the call with representative parameters, and use of the result. The
  snippet is type-checked against the generated SDK, like README examples
  ([F34](f34-readme-and-repo-scaffolding.md)).
- **Provider formats.** `openapi.code_samples` is a provider name, or a map of provider → boolean
  ([config reference](https://www.stainless.com/docs/reference/config/),
  [docs integrations](https://www.stainless.com/docs/docs-integrations/)):

| Value | Written into the spec as |
|---|---|
| `mintlify`, `redocly`, `bump.sh`, `gitbook`, `x-codeSamples` | `x-codeSamples` entries of `{lang, source}` |
| `readme` | `x-readme.samples-languages` |
| `stainless` | `x-stainless-snippets` |

  - **Conflict, UNCONFIRMED:** the ReadMe, Mintlify and GitBook sub-pages call the field
    `x-code-samples` (hyphenated). Stainlex writes `x-codeSamples`, which those tools also read, and
    accepts either spelling on input.
- **Languages.** `openapi.code_sample_languages` maps language → boolean. Default: every configured
  target on, `curl` and `powershell` off. The language value `http` (from the `skip`/`only` language list)
  applies to raw-HTTP samples.
- **Hand-written overrides.** An `x-stainless-snippets` block already in the input spec replaces the
  generated snippet for that operation and language ([extensions](https://www.stainless.com/docs/openapi/extensions/)).
- **Delivery.** The decorated spec is written by the [OpenAPI target](f32-openapi-target.md) and as a CI
  artefact ([F40](f40-preview-builds-and-ci.md)); it replaces the hosted documented-spec URL Stainless
  offered ([P8](../01-principles/principles.md)).
- **Determinism.** Snippets are ordered by language then operation, so an unchanged input produces an
  unchanged spec ([P3](../01-principles/principles.md)).

**Stainless behaviour honoured**
- Every key and extension in the front-matter, as above. References:
  [docs platform](../03-stainless-reference/docs-platform.md),
  [OpenAPI extensions](../03-stainless-reference/openapi-extensions.md),
  [config reference](../03-stainless-reference/config-reference.md),
  [key mapping — extensions](../04-migration/key-mapping-extensions.md).
- `openapi.code_samples.bump.sh` names the YAML key `bump.sh` under `openapi.code_samples`; the dot is
  part of the key's own name, and the wiki writes the path unescaped, as the
  [config reference](../03-stainless-reference/config-reference-readme-openapi-settings.md) does
  ([machine schema](https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json)).

**Out of scope**
- Hosting a docs site ([F45](f45-docs-site.md)).
- Snippets for languages that are not enabled as targets (other than `curl` and `powershell`).

**Evidence**
- https://web.archive.org/web/20260517213612/https://app.stainless.com/config.schema.json (Stainless's machine config schema, Wayback capture of 2026-05-17), retrieved 2026-10-28.
- https://www.stainless.com/docs/docs-integrations/ (and its readme, mintlify, bumpsh and gitbook
  sub-pages), retrieved 2026-10-28.
- https://www.stainless.com/docs/openapi/generate-repo/, retrieved 2026-10-28.
- https://www.stainless.com/docs/reference/config/, retrieved 2026-10-28.
- https://www.stainless.com/docs/openapi/extensions/, retrieved 2026-10-28.
- Notes: [raw 06 §12](../99-method/raw/06-spec-targets-workflow-research.md),
  [raw 03 §6](../99-method/raw/03-platform-and-workflow.md).

**Acceptance**
1. `code_samples: mintlify` with TypeScript and Python enabled writes two `x-codeSamples` entries on every
   configured operation and none on unconfigured ones.
2. `code_samples: readme` writes `x-readme.samples-languages` instead.
3. `code_sample_languages: {curl: true}` adds a curl sample; without it there is none.
4. An operation carrying a hand-written `x-stainless-snippets.python` keeps that text verbatim.
5. Every generated snippet type-checks against its SDK. A hand-written `x-stainless-snippets` entry is the customer's text, kept verbatim and never compiled (ruling R36).

---

**2026-12-23 (M18 task 1375): until F36 ships, its keys report a Note.** `openapi.code_samples` (either form, every sub-key) and `openapi.code_sample_languages` raise `Config/NotYetHonoured` as a **Note**, "it changes the published OpenAPI spec, not the SDK", for every target, so they no longer refuse a build (they were an Error whenever a target was generated). The evidence that they leave the SDK alone: Honcho sets `code_samples: mintlify` (H `openapi.stainless.yml:166-167@d0fe5da`) and honcho-python-core@9be4f05 holds no `codeSamples`, `code_samples` or `mintlify`; knock sets `code_samples: { stainless: true }` (`test/fixtures/config/real/knocklabs-docs/stainless.yml:439-441`) and knock-go@4b86a0d and knock-python@bed392e hold none; isaacus sets `code_samples: mintlify` and its Python and TypeScript pins mention Mintlify only in a changelog line about the spec. The rule is one list, `publishedSpecKeys`, judged by `UnhonouredKeyReportService` before the D22 tier ([F2](f02-config-file.md)). No status change: the snippets themselves are still phase 4.

**2026-12-25 (M8 task 721, D173, D174): acceptance 4 holds in SDKJSON.** A hand-written `x-stainless-snippets` entry replaces the generated `<language>.default` snippet verbatim, and each `x-stainless-examples` request adds a `custom:<name>` snippet (`CodeSnippetService`, `SdkJsonService`); `it('keeps x-stainless-snippets text verbatim')` and `it('adds a custom:<title> snippet and snippet response per example')` in `packages/sdk-json/src/services/sdk-json.acceptance.spec.ts`. No status change: the published-spec keys (`openapi.code_samples`) still wait on M20.

**2026-12-26 (M20 tasks 1557 and 1561): honoured through `targets.openapi`.** `openapi.code_samples` and
`openapi.code_sample_languages` change only the published spec, so the [OpenAPI target](f32-openapi-target.md) writes them, from
the snippets of SDKJSON. Without that target, `Docs/OpenApiTargetMissing` says so; samples that are asked for and not
written raise `Docs/CodeSamplesNotWritten`. For ReadMe the code goes to `x-readme.code-samples`, beside
`samples-languages`, which holds names only. Since task 1568 `build` writes the target, and both keys
are honoured.

**Depends on:** [F8](f08-openapi-extensions.md), [F21](f21-typescript.md), [F22](f22-python.md),
[F23](f23-go.md), [F24](f24-java.md), [F25](f25-kotlin.md), [F26](f26-ruby.md), [F27](f27-php.md),
[F28](f28-csharp.md), [F34](f34-readme-and-repo-scaffolding.md)
**Applies:** [P1, P3, P8](../01-principles/principles.md) · **Catalogue:** [all features](index.md)

**Note, 2026-12-25 (M19, user ruling N2): `x-codeSamples` is read once, at import.** A hand-written `x-codeSamples` in
the spec has no effect on a build. When `init` guesses a config, or imports a Fern, Speakeasy or Mintlify project, it
turns each sample into an `x-stainless-snippets` entry through `openapi.transforms`, so the snippet override above is
the only way a hand-written snippet reaches the output ([F9](f09-config-bootstrap.md)).

**Note, 2026-12-26 (R-J).** The Go snippet of a method that only streams is its `<Method>Streaming` call and a loop over
the events, and so is the README Usage example that names one. The README blocks about one call's result (request options,
errors, timeouts, retries, raw response) still show none for such a method.

**Note, 2026-12-26 (ruling R84: R-M, R-N, R-O).** A Go sample writes every value its params field takes: a list, an enum's
constant, a params struct with its required fields, on both editions. Since 2026-12-30 it writes a date and a v1
union of primitives too ([F23](f23-go-v2-runtime.md)); a file inside a struct still leaves the sample out. A sample left out is reported once per cause for each SDK target, curl and PowerShell
(`Docs/CodeSamplesNotWritten`, a Note with the count, the methods in its detail), only when the `docs` or the `openapi` target is built, which show samples to readers; the
MCP docs index alone reports none. The curl and PowerShell samples send an OAuth 2 token as `Authorization: Bearer`, read
from the variable of the option that takes the token, else from `<CLIENT>_ACCESS_TOKEN`, a name of stainlex's own.
