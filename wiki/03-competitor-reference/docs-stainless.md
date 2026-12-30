---
title: Docs sites and code samples, Stainless
sources:
  - https://github.com/stainless/docs-platform/tree/5ae2b1f9b416db2ebb18d3ad3308c95580ec51f4
  - https://www.npmjs.com/package/@stainless-api/docs
  - https://www.npmjs.com/package/@stainless/sdk-json
  - https://www.npmjs.com/package/@stainless-api/docs-ai-chat
  - https://github.com/timescale/Tiger-Data-Docs/tree/693632deba4e0a51938ec53044fa8e4103e52abe
  - https://github.com/chamelaion/chamelaion-api-docs/tree/070334e2f971eb0fc459e49e4c7fc0387d74ef4a
  - https://www.stainless.com/docs/docs-platform/
  - https://www.anthropic.com/news/anthropic-acquires-stainless
retrieved: 2026-12-24
---

# Docs sites and code samples, Stainless

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records what the **Stainless Docs Platform** generated and
how, as competitor research for phase 3 ([P11, P12](../01-principles/principles.md)). The docs output is
specified in [F45](../02-spec/f45-docs-site.md) and the code samples in [F36](../02-spec/f36-code-samples.md).
The earlier research is [docs platform](../03-stainless-reference/docs-platform.md). This page adds only
facts that are **new or changed** since that page, read mostly from source code.
Matrix: [docs-comparison](docs-comparison.md).

All URLs retrieved 2026-12-24. Paraphrased, not quoted. File paths are given as `repo@commit:path`.

## Status on 2026-12-24 (changed)

- **The public docs are offline.** `https://www.stainless.com/`, `/docs/docs-platform/` and
  `/docs/docs-integrations/` all return a 301 to the Anthropic acquisition announcement
  (https://www.anthropic.com/news/anthropic-acquires-stainless, checked with curl). `https://stldocs.app/`
  did not answer. Whether customer `*.stldocs.app` subdomains still serve is UNCONFIRMED. The Internet
  Archive was offline on the retrieval date, so no archived page was re-read. The source code below is
  now the best evidence.
- **The source repo is frozen.** `stainless/docs-platform` is MIT. Its `main` HEAD is the pinned commit
  `5ae2b1f9` (2026-05-08); the last push was 2026-06-15 (GitHub API). Pinned in stainlex as
  `test/reference/docs-platform-5ae2b1f9`.
- **npm is ahead of the repo.** The last published `@stainless-api/docs` is `1.0.0-beta.143`
  (2026-05-17, MIT). The repo at `5ae2b1f9` holds `1.0.0-beta.140`
  (`stainless/docs-platform@5ae2b1f9:packages/stl-starlight/package.json`). The npm package ships its
  TypeScript sources, so beta.143 can be read from the tarball. Both public customer repos found pin
  beta.143. **Stainlex should treat beta.143 as the compatibility target**, not the repo HEAD.

## What it generates

An Astro + Starlight site that the customer owns, with an API reference rendered from **SDKJSON**:

- one reference page per resource and per method, in every SDK language plus HTTP;
- a Markdown twin of every reference page;
- a generated `/llms.txt`;
- guides from Starlight's content collection;
- a search index (Pagefind by default, Algolia when keys are set).

### Package layout (from the repo)

| Package (npm name) | Path at `5ae2b1f9` | Role |
|---|---|---|
| `@stainless-api/docs` | `packages/stl-starlight/` | Astro integration `stainlessDocs()` and Starlight plugin `stainlessStarlight()` |
| `@stainless-api/docs-ui` | `packages/docs-ui/` | React components for the reference, routing and Markdown rendering |
| `@stainless-api/docs-search` | `packages/docs-search/` | Search UI and providers: `algolia.ts`, `pagefind.ts`, `fuse.ts` |
| `@stainless-api/ui-primitives` | `packages/ui-primitives/` | Design primitives and icons |
| `@stainless/sdk-json` | not in the repo | SDKJSON types and the generator (see below) |
| `@stainless-api/docs-ai-chat` | not in the repo | AI chat plugin; npm declares **no licence** (npm, 0.1.0-beta.63) |

Sample apps: `apps/dev-docs/` (a full site with guides under `src/content/docs/`) and `apps/dev-stl-docs/`
(custom spec loading from `apps/dev-stl-docs/sample-configs/{pet-store,stainless-v0}/`).

## SDKJSON (new: shape found)

- **Where it lives.** The types and the generator are in the npm package `@stainless/sdk-json`
  (latest `0.1.0-beta.11`, 2026-05-08). Its `package.json` declares **no licence**. It bundles
  `vendor/preview.worker.docs.js` (a compiled codegen worker) and per-language README templates under
  `vendor/templates/`. The docs-platform repo only imports it (46 imports of `@stainless/sdk-json`).
  So the shape is **published but not open-licensed**: stainlex may describe and interoperate with it,
  not copy or bundle it ([F45](../02-spec/f45-docs-site.md) already says this).
- **Type file.** `@stainless/sdk-json@0.1.0-beta.11:dist/index.d.ts` (1,603 lines) declares the spec
  model, reached through the `./spec` export. `index.d.ts` (2,474 lines) declares the generator API
  (`generateSpecFromStrings`, `previewWorkerCode`, `LanguageGenerateQuery`).
- **Top-level `Spec` object** (paraphrased field list, from `dist/index.d.ts`):

| Field | Holds |
|---|---|
| `name`, `kind: 'spec'` | Project name and node kind |
| `security_schemes` | List of auth schemes: type (bearer, query, header, oauth2, basic, digest), name, title, header, example |
| `resources` | Map of resource key to `Resource` |
| `diagnostics` | Map of path to diagnostic list |
| `docs` | The `docs` section of the Stainless config (optional) |
| `metadata` | Per language: `repo_url`, `code_url`, `package_title`, `version`, `install` |
| `readme` | Per language: README text |
| `decls` | Per language: map of node id to a language declaration node |
| `snippets` | Per snippet language (`python.default`, `http.curl`, `http.powershell`, ...): map of method path to a `default` snippet plus any number of `custom:<name>` snippets |
| `snippetResponses` | HTTP example responses per method: `default` list (status, content, content type) plus `custom:<name>` lists |

- **Nodes.** `Resource` has `kind: 'resource'`, `name`, `title`, `configRef`, `stainlessPath`, `models`,
  `methods`, optional `subresources`, and per language a `Name`/`QualifiedName`. `Method` has
  `kind: 'http_method'`, `httpMethod`, `endpoint`, `summary`, `description`, `deprecated`, `security`,
  `oasRef`. `Model` has `kind: 'model'`, `isImplicit`, `oasRef`.
- **Languages.** `cli, csharp, go, http, java, kotlin, node, php, python, ruby, terraform, typescript`.
  Each has its own declaration union, for example `GoDeclFunction` with `parameters`, `returnType`,
  `docstring`, `paramsChildren`, `responseChildren`.
- **`custom:` snippets** are the slot that `x-stainless-snippets` / `x-stainless-examples` fill
  (inferred from the key shape; the mapping is UNCONFIRMED).
- **Addressing.** Every node carries a `stainlessPath` (a literal path from the spec root), a `configRef`
  into `stainless.yml` and an `oasRef` into the OpenAPI document. Routes are built from `stainlessPath`
  (`@stainless-api/docs-ui/routing`: `parseStainlessPath`, `generateRoute`).

## Setup and config (changed)

The integration options come in two layers, both typed in source:

- **`stainlessDocs({...})`** (`packages/stl-starlight/stl-docs/loadStlDocsConfig.ts`):
  `apiReference`, `tabs` (label, link, sidebar, hidden), `header.layout` (`default`/`stacked`) and
  `header.links`, `disableCredits`, `fonts`, `contextMenu`, `renderPageDescriptions`, `ogImage`, and
  `experimental` (`starlightCompat`, `enableClientRouter`, `aiChat.handlerEntrypoint`,
  `disableProseMarkdownRendering`, `linkGroupTitlesToOverviewPages`). It passes through these Starlight
  keys: `title`, `logo`, `description`, `tagline`, `head`, `defaultLocale`, `customCss`,
  `tableOfContents`, `editLink`, `favicon`, `locales`, `lastUpdated`, `pagination`, `sidebar`,
  `expressiveCode`. Other Starlight options (`components`, `plugins`, `pagefind`, `routeMiddleware`) are
  only reachable through `experimental.starlightCompat`.
- **`apiReference`** (`packages/stl-starlight/plugin/loadPluginConfig.ts`): `stainlessProject`
  (required), `apiKey`, `versions`, `basePath` (default `/api`), `excludeLanguages`, `defaultLanguage`
  (default `http`), `breadcrumbs`, `expandResources` (auto when the API has under 20 endpoints),
  `highlighting.themes` (Shiki), `contentPanel.layout` (`double-pane`/`single-pane`), `propertySettings`,
  `contextMenu`, `experimentalRequestBuilder`, `experimentalPrerender`, `experimentalCollapsibleSnippets`,
  and `llmsTxt` (`disabled`, `description`, `detailThreshold`, default 2000 routes).
- **Loading SDKJSON.** At `5ae2b1f9` the hook is `loadSpecs`; the default loader calls the Stainless API
  with a key from `apiKey`, `STAINLESS_API_KEY` or the `stl` CLI login, or reads local files named by
  `OPENAPI_PATH` and `STAINLESS_CONFIG_PATH`, then runs `generateSpecFromStrings`
  (`packages/stl-starlight/plugin/specs/defaultSpecLoader.ts`). In beta.143 the hook is renamed
  `loadSDKJSONFiles`, and a `fileSystemSDKJSONLoader({specPath, configFilePath, languages,
  generateSDKJSON?, override?})` helper is exported
  (`@stainless-api/docs@1.0.0-beta.143:plugin/specs/fileSystemSDKJSONLoader.ts`).
- **The migration seam.** `generateSDKJSON` takes the raw spec, the raw config, one language and the
  project name, and returns `{spec}`. A forked customer site can therefore swap Stainless's generator
  for stainlex's by changing one function in `astro.config.ts`, while keeping every page and option.
  `override` sets `repo_url`, `code_url`, `version` and `install` per language, which the file loader
  cannot know (chamelaion's config comments that it defaults every SDK to `0.0.1`).

### Least-brain-work teardown (first live docs)

1. Create an Astro project; install `@stainless-api/docs`, `@astrojs/starlight`, React and `astro`.
2. In `astro.config.ts`, add `stainlessDocs({ title, apiReference: { stainlessProject } })`.
3. Provide SDKJSON: a Stainless API key, or `fileSystemSDKJSONLoader` pointing at `openapi.yml` and
   `stainless.yml`, as both public customers do.
4. Add guides under `src/content/docs/`, and the sidebar with `generateAPIReferenceItems()`.
5. Build and deploy; both customers use a static host.

Concepts to learn: Astro, Starlight content collections, SDKJSON, `stainlessPath`, the sidebar
placeholder. Keys: about four.

## API reference features (new detail)

- **Language switcher.** `defaultLanguage` sets the first choice; `excludeLanguages` hides some.
- **Snippets.** Per method from `Spec.snippets`; HTTP has curl and PowerShell.
- **Try-it.** `experimentalRequestBuilder` turns on a request builder
  (`plugin/components/RequestBuilder/`). It is off by default, and its auth handling is UNCONFIRMED.
- **Context menu.** "Copy as Markdown" and "Open in ChatGPT" links, on by default; `thirdParty: false`
  hides the third-party ones.
- **Layouts.** Double-pane or single-pane content, collapsible snippets and descriptions.
- **Open Graph images** with a function-signature component (`stl-docs/og-image/`).

## Guides, search, llms.txt and `.md` twins (changed)

- **Guides.** Markdown, MDX or Markdoc in Starlight's content collection. A **Mintlify compatibility
  layer** ships: `Accordion`, `AccordionGroup`, `Card`, `Columns`, `Frame`, `Tab`, `Tabs` and callouts
  (`stl-docs/components/mintlify-compat/`, export `./stainless-docs/mintlify-compat`). This suggests
  Stainless planned to absorb Mintlify customers.
- **`.md` twins.** Routes `<basePath>/index.md` and `<basePath>/<slug>/index.md`
  (`plugin/index.ts`, entry point `plugin/routes/markdown.ts`). These are API reference pages; prose
  pages get Markdown through the "Copy as Markdown" menu.
- **`llms.txt`: now CONFIRMED.** The integration generates `/llms.txt` at build time
  (`plugin/routes/llms.ts`), listing prose pages and reference resources. Above `detailThreshold` routes
  it lists resources only; below, resources and methods. This closes the open item in
  [docs platform](../03-stainless-reference/docs-platform.md). Tiger Data turns it off in favour of the
  community `starlight-llms-txt` plugin (`Tiger-Data-Docs@693632de:astro.config.ts`).
- **Search.** If `PUBLIC_ALGOLIA_APP_ID` is set, Algolia is used (index built with
  `PRIVATE_ALGOLIA_WRITE_KEY`, `plugin/buildAlgoliaIndex.ts`); otherwise the default, Starlight's
  Pagefind (`plugin/components/search/Search.astro`). `docs-search` also has a `mcp.ts`.

## Versioning and changelog

- `apiReference.versions` takes a list of `{version, stainlessProject, branch}`. At `5ae2b1f9` only the
  first entry's `branch` is read (`loadPluginConfig.ts`); a version switcher in the UI was not found.
  Multi-version reference is UNCONFIRMED.
- No changelog feature. Changelogs lived in each SDK repo (release-please).

## Theming, hosting and licence

- **Theming.** `customCss`, `fonts` (Geist by default), `theme.css` CSS variables, Shiki themes, logo,
  header layout and links, and `disableCredits` to remove "powered by" credit.
- **Hosting.** Static by default (`experimentalPrerender` true). The dev app shows an optional Cloudflare
  SSR adapter. Chamelaion deploys with `withastro/action` to GitHub Pages
  (`chamelaion-api-docs@070334e2:.github/workflows/deploy-pages.yml`).
- **Licence and lock-in.** Integration and UI packages are MIT. The lock-in is the unlicensed
  `@stainless/sdk-json` (types plus generator) and the unlicensed `docs-ai-chat`. A forked site still
  installs both from npm, so the site builds only as long as npm keeps serving them.

## Candidate public customer repos

| Repo | Commit | Paths | Notes |
|---|---|---|---|
| `timescale/Tiger-Data-Docs` | `693632deba4e0a51938ec53044fa8e4103e52abe` | `astro.config.ts`, `stainless/openapi.yml`, `stainless/stainless.yml`, `src/content.config.ts`, `package.json` | CC-BY-4.0 (plus code licence file); beta.143 on Astro 7 and Starlight 0.43; `fileSystemSDKJSONLoader`, HTTP only, own `llms.txt`; actively pushed 2026-12-23 |
| `chamelaion/chamelaion-api-docs` | `070334e2f971eb0fc459e49e4c7fc0387d74ef4a` | `astro.config.ts`, `stainless/openapi.yaml`, `stainless/stainless.yml`, `src/content/docs/`, `.github/workflows/deploy-pages.yml` | **no licence declared**: read only, do not copy; beta.143 on Astro 6; sidebar transforms and `docs-ai-chat` |
| `mrmartineau/stainless-docs-test` | `4024c2bcd590b9d6380f402dd4a8b45c69f1e4cc` | `astro.config.ts`, `src/content/docs/` | a test site; licence not checked |

Both of the first two are pinned in stainlex under `test/reference/`.

## Migrating away

A migrating customer has `astro.config.ts`, `src/content/docs/**` (MDX), `stainless/openapi.yml` and
`stainless/stainless.yml`, and `package.json`. To leave Stainless, they only need to replace the SDKJSON
source (`generateSDKJSON`, or a pre-generated JSON file) and the CI that ran the Stainless build. The
pages, the sidebar code and the theme stay. The usage of `@stainless-api/docs` itself can stay, provided
that `@stainless/sdk-json` still installs.
