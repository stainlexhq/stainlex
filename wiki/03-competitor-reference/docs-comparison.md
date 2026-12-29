---
title: Docs sites and code samples, comparison
sources:
  - https://github.com/stainless/docs-platform/tree/5ae2b1f9b416db2ebb18d3ad3308c95580ec51f4
  - https://www.npmjs.com/package/@stainless-api/docs
  - https://www.npmjs.com/package/@stainless/sdk-json
  - https://buildwithfern.com/learn/docs/getting-started/quickstart
  - https://buildwithfern.com/learn/docs/api-references/api-explorer
  - https://www.speakeasy.com/docs/sdk-docs/code-samples/generate-code-samples
  - https://www.mintlify.com/docs/organize/settings-api.md
  - https://www.mintlify.com/docs/ai/llmstxt
  - https://scalar.com/pricing
  - https://github.com/PaloAltoNetworks/docusaurus-openapi-docs
  - https://github.com/bump-sh/cli
  - https://gitbook.com/docs/api-references/openapi
retrieved: 2026-12-24
---

# Docs sites and code samples, comparison

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page is the **matrix** for research lane 3 of phase 3, which
covers generated API docs sites and code samples ([P11, P12](../01-principles/principles.md)). The
maintainer has ruled that stainlex's docs output is an Astro/Starlight project built to Stainless parity
first ([F45](../02-spec/f45-docs-site.md), [F36](../02-spec/f36-code-samples.md)). Extras like try-it,
changelog and theming come in a later milestone.

Each cell's evidence is on the vendor page: [Stainless](docs-stainless.md), [Fern](docs-fern.md),
[Speakeasy](docs-speakeasy.md), [Mintlify](docs-mintlify.md), [others](docs-others.md). All
retrieved 2026-12-24. "?" means UNCONFIRMED.

## Matrix: product shape

| | Stainless | Fern | Speakeasy | Mintlify | ReadMe | Scalar | Redocly | Docusaurus plugin | Bump.sh | GitBook |
|---|---|---|---|---|---|---|---|---|---|---|
| What it is | Astro integration in a site you own | Hosted docs | Code samples for others' docs | Hosted docs | Hosted hub | MIT renderer plus hosted docs | MIT Redoc plus hosted platform | MIT plugin, MDX into your repo | Hosted reference hubs | Hosted docs plus API blocks |
| Config file | `astro.config.ts` (`stainlessDocs`) | `fern/docs.yml`, `fern.config.json` | `.speakeasy/workflow.yaml` `codeSamples` | `docs.json` | dashboard + `rdme` | `scalar.config.json` | `redocly.yaml` | `docusaurus.config` | CLI flags | dashboard / Git |
| Reference source | SDKJSON (spec + `stainless.yml`) | OpenAPI, AsyncAPI, gRPC, OpenRPC | OpenAPI | OpenAPI, AsyncAPI | OpenAPI | OpenAPI | OpenAPI | OpenAPI | OpenAPI, AsyncAPI | OpenAPI |
| Keys to first live docs | ~4 | ~5 | n/a (needs a vendor) | 4 required | ? | ~3 | ? | ~4 | ~3 flags | ~2 |
| Account needed | Stainless key, or none with the file loader | No (guest publish), yes to keep | Yes | No (`mint deploy`) | Yes | Yes | Yes | No | Yes | Yes |
| Renderer licence | MIT (types and generator unlicensed) | Closed (old fork Apache-2.0) | n/a | Closed | Closed | MIT | MIT (CE) | MIT | Closed (CLI MIT) | Closed |

## Matrix: API reference

| | Stainless | Fern | Speakeasy | Mintlify | ReadMe | Scalar | Redocly | Docusaurus | Bump.sh | GitBook |
|---|---|---|---|---|---|---|---|---|---|---|
| Per-language SDK pages (signatures, types) | **Yes**, every SDK | No (snippets only) | SDK-repo Markdown | No | No | No | No | No | No | No |
| Language switcher | Yes | Yes | via vendor | Yes | Yes | Yes | Yes | Yes | ? | ? |
| SDK snippets source | Own SDKJSON | Fern SDKs only, dynamic | Generates `x-codeSamples` | `x-codeSamples` + HTTP | `x-readme` | `x-codeSamples` + snippetz | `x-codeSamples` | `x-codeSamples` + generated | custom samples | ? |
| Try-it | Experimental request builder | Yes, via proxy | via vendor | Yes, proxy toggle | Yes | Yes (API client) | Yes | Yes | Yes | Yes (Scalar) |
| Auth in try-it | ? | Spec schemes, key injection for logged-in readers, OAuth scopes | via vendor | Spec schemes; `display: auth` | ? (keys tied to logs) | Yes | ? | Persistence options, masked | ? | ? |

## Matrix: content, AI and operations

| | Stainless | Fern | Speakeasy | Mintlify | ReadMe | Scalar | Redocly | Docusaurus | Bump.sh | GitBook |
|---|---|---|---|---|---|---|---|---|---|---|
| Guides | MD / MDX / Markdoc (Starlight) | MDX + React | none | MDX | Markdown | MD / MDX | MD | MDX | Markdown | Blocks |
| Search | Pagefind, or Algolia | Algolia + API facets | none | Semantic + keyword | ? | ? | Yes | Docusaurus plugins | ? | Yes |
| AI chat | Bring your own handler | Ask Fern | none | Assistant (Pro) | Ask AI | ? | Assistant | none | Ask AI | ? |
| `llms.txt` | Yes, generated | Yes | none | Yes, plus `llms-full.txt` | Yes | ? | ? | none built in | ? | Yes |
| `.md` twins | Reference pages | All pages, plus `Accept` header | SDK-repo `docs/` | All pages | Yes | ? | ? | none | ? | All pages |
| Versioning | `versions` (single in practice) | `versions` + per-version YAML | n/a | Navigation level | Branch per version | ? | Yes | `versions` per spec | Branches | Spec versions |
| Changelog | none (SDK repos) | Dated folder + RSS | none | `<Update>` page | Yes | ? | ? | none | **Spec-diff changelog** | **Pull-request changes check** |
| Theming | CSS vars, fonts, Shiki, header | Rich YAML + React | n/a | Themes + CSS | ? | Themes | ? | Docusaurus | ? | ? |
| Hosting | Any static host | Fern, or Enterprise Docker | n/a | Mintlify, static export, Enterprise | ReadMe | Scalar, or self-host the renderer | Redocly | Any static host | Bump.sh | GitBook |
| Exit cost | Low (replace SDKJSON source) | Medium (YAML nav, components) | Low (standard extension) | Medium (nav, components) | Medium (Git mirror) | Low (renderer) | Low (CE) | None | Medium | Medium |

## Cheapest first deploy (least brain work, ranked)

1. **Fern guest publish**: `fern init --docs`, then `fern generate --docs --guest`. No account.
2. **Mintlify**: `mint new`, set `openapi`, then `mint deploy`. No account.
3. **Docusaurus plugin**: an existing Docusaurus site plus four keys and `gen-api-docs`. Self-hosted.
4. **Stainless (post-wind-down)**: an Astro project, `stainlessDocs()` and `fileSystemSDKJSONLoader`.
   The unlicensed `@stainless/sdk-json` is still needed.

None of them gives per-language SDK reference pages except Stainless. That is the parity moat stainlex
inherits.

## What stainlex should do simpler or better (recommendations, mine)

These are **my recommendations** (the research agent's), for the maintainer to accept or reject. They are
not decisions.

### Parity milestone (Astro/Starlight, Stainless parity)

1. **Be a drop-in `generateSDKJSON`.** Ship a function matching the `generateSDKJSON` signature of
   `fileSystemSDKJSONLoader` in `@stainless-api/docs@1.0.0-beta.143`: raw spec, raw config, one language
   and the project name in; `{spec}` out. Then a forked Stainless docs repo (Tiger Data, chamelaion)
   migrates by editing **one line** of `astro.config.ts`. Test it against the two pinned customer repos.
   This is the cheapest high-value parity step.
2. **Emit SDKJSON in the `@stainless/sdk-json` `Spec` shape**, but never depend on that package. Write
   stainlex's own I-prefixed types from the observed field list (`resources`, `decls`, `snippets` with
   `default` and `custom:<name>`, `snippetResponses`, `metadata`, `readme`, `security_schemes`,
   `stainlessPath`/`configRef`/`oasRef`). Fill `metadata.version` and `install` from the real release
   state, which fixes the file loader's `0.0.1` default that chamelaion works around.
3. **Fresh sites must not need the unlicensed packages.** A fresh `stainlex docs` scaffold should not
   import `@stainless/sdk-json` or `@stainless-api/docs-ai-chat`, because neither declares a licence. Two
   paths: render with the MIT `@stainless-api/docs` packages plus a stainlex shim for the few type
   imports, or render with stainlex's own Starlight plugin. **Open question for the maintainer.**
4. **Make `llms.txt` and `.md` twins cover every page.** Stainless twins only reference pages and
   generates a two-mode `llms.txt`. Stainlex should twin prose pages too, as Fern, Mintlify and GitBook
   do, and keep Stainless's `detailThreshold` behaviour. Add `llms-full.txt`, which is cheap at build time.
5. **Make Pagefind the only default search.** Algolia stays the user's own choice via the same
   `PUBLIC_ALGOLIA_*` variables, so a migrated site keeps working. Add API facets (method, resource) via
   Pagefind filters: Fern's facet list is a good target.
6. **Write F36 code samples from the same snippets as SDKJSON**, so the site and third-party vendors
   show identical code. Also emit an **OpenAPI Overlay** file alongside the decorated spec, as Speakeasy
   does; Mintlify applies overlays natively.
7. **Default to static, deployable anywhere.** Provide one GitHub Pages workflow template
   (`withastro/action`, as chamelaion uses). No hosted preview service ([P8](../01-principles/principles.md)).
8. **Make multiple versions real.** Stainless's `versions` reads only the first branch. Defer real
   multi-version to extras, but keep the config key accepted with a `Config/NotYetHonoured` note
   ([P1](../01-principles/principles.md)).

### Extras milestone (Fern/Speakeasy-style)

1. **Try-it.** Embed the MIT `@scalar/api-client`/`api-reference` rather than build one. It is the
   engine GitBook uses. Requests go browser-direct by default; an optional user-run CORS proxy (no
   hosted proxy, P8). Auth comes from `security_schemes`, with credentials kept in `sessionStorage` as
   Fern does. A server allowlist mirrors Fern's `explorer-proxy-hosts`.
2. **A changelog computed from spec diffs**, à la Bump.sh, using stainlex's own breaking-change detection
   ([breaking-change research](../03-stainless-reference/breaking-change-observed-v1.md)): one dated page
   per release, plus an RSS/Atom feed (Fern's feed URLs are a good model). It is better than Fern's
   hand-written folder, because it is generated.
3. **Spec-change pull-request comment**, like GitBook's `Changes` check, through the existing CI
   workflow ([F40](../02-spec/f40-preview-builds-and-ci.md)).
4. **Dynamic snippets** (Fern) that update as try-it parameters change, generated from SDKJSON
   declarations. Highest effort; last.
5. **Theming via Starlight's own CSS variables and `customCss`** plus a small token set (colours, fonts,
   logo). No React header/footer API; Starlight component overrides already cover that.
6. **Migration importers** for `docs.json` (Mintlify) and `docs.yml` (Fern) navigation into the Starlight
   sidebar, plus MDX component shims. Stainless's `mintlify-compat` set (`Accordion`, `Card`, `Columns`,
   `Frame`, `Tabs`, callouts) is the precedent. Mintlify's own Fern importer shows this is a real
   acquisition lever.
7. **AI chat stays out of scope** (F45). Expose the existing `aiChat.handlerEntrypoint` contract only if a
   migrated site already uses it.
