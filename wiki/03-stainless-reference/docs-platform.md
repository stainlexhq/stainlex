---
title: Docs platform
sources:
  - https://www.stainless.com/docs/docs-platform/
  - https://www.stainless.com/docs/docs-platform/quickstart/
  - https://www.stainless.com/docs/docs-platform/hosting-and-deploys/
  - https://www.stainless.com/docs/docs-platform/advanced/custom-sdk-json/
  - https://www.stainless.com/docs/docs-platform/customization/ai-chat/
  - https://www.stainless.com/docs/docs-platform/customization/analytics/
  - https://www.stainless.com/docs/docs-platform/customization/custom-domain/
  - https://www.stainless.com/docs/docs-platform/project-structure/
  - https://www.stainless.com/docs/docs-integrations/
  - https://www.stainless.com/docs/openapi/generate-repo/
  - https://www.stainless.com/pricing
  - https://scalar.com/resources/stainless-wind-down
retrieved: 2026-10-28
---

# Docs platform

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page covers the documentation products Stainless offered:

- the Astro-based **Stainless Docs Platform**, with its SDKJSON-driven API reference;
- **code samples** written back into the OpenAPI spec for third-party docs tools.

The owning stainlex features are [F45](../02-spec/f45-docs-site.md) and [F36](../02-spec/f36-code-samples.md).

**Sources.** All retrieved 2026-10-28. Archive copies are at `https://web.archive.org/web/2026*/<url>`.

| Key | Source |
|---|---|
| [DP] | https://www.stainless.com/docs/docs-platform/ |
| [DQ] | https://www.stainless.com/docs/docs-platform/quickstart/ |
| [DH] | https://www.stainless.com/docs/docs-platform/hosting-and-deploys/ |
| [DS] | https://www.stainless.com/docs/docs-platform/advanced/custom-sdk-json/ |
| [DC] | https://www.stainless.com/docs/docs-platform/customization/ai-chat/ |
| [DA] | https://www.stainless.com/docs/docs-platform/customization/analytics/ |
| [DD] | https://www.stainless.com/docs/docs-platform/customization/custom-domain/ |
| [PS] | https://www.stainless.com/docs/docs-platform/project-structure/ |
| [DI] | https://www.stainless.com/docs/docs-integrations/ |
| [GR] | https://www.stainless.com/docs/openapi/generate-repo/ |
| [PR] | https://www.stainless.com/pricing |
| [SC] | https://scalar.com/resources/stainless-wind-down (written by a competitor) |

---

## Stainless Docs Platform

### What it is
- **A site you own.** Each docs site is a complete Astro project that belongs to the customer. Stainless's
  integration `stainlessDocs` lives in the `@stainless-api/docs` package [DP][DS].
- **Status.** The platform was in public beta, and its APIs could still break before 1.0 [DP]. The public beta
  began in 2026-03, per the changelog ([raw 07](../99-method/raw/07-reference-research.md)).
- **Where the repo lives.** The site's repository was created in `stainless-sdks`. At the wind-down, customers
  had to fork it out and take over CI, hosting and the domain themselves [SC].

### API and SDK reference
- **SDKJSON.** The reference is generated from **SDKJSON**, a description of each SDK's public surface built
  from the spec and `stainless.yml` [DS].
- **Per-language pages.** Each language gets its own page, with language-specific signatures, parameters,
  return types and types. Readers can switch language. There is also a full HTTP reference with curl
  snippets [DP].
- **Sidebar.** `generateAPIReferenceItems()` builds the reference sidebar [DS].
- **Custom generation.** SDKJSON generation can be overridden with a custom `generateSDKJSON` hook, or by
  loading files from disk with `fileSystemSDKJSONLoader`. This removes the need to call the Stainless API [DS].
- **Live preview.** The local dev server watches the spec and config and regenerates the reference while
  you edit [DP].

### Guides and authoring
- **Formats.** Guides can be written in Markdown, MDX or Markdoc, under `src/content/docs/` [PS][DP].
- **Components.** A component library is provided. Starlight components and plugins are compatible but
  experimental [DP].
- **Extras.** Variables and shared data, Markdown partials, a logo, styles and fonts (Geist by default),
  Open Graph images, and navigation, tabs and routing ([llms.txt page list](https://www.stainless.com/docs/llms.txt)).

### Search and AI
- **Search index.** The index is built from SDK metadata rather than by scraping HTML. Results can be
  filtered by language and narrowed by resource, method, type or property [DP].
- **Algolia.** Optional, configured with keys in the hosting project [DH].
- **Chat widget.** A RAG "chat widget" sits in the bottom-right corner. The customer supplies the backend
  handler [DC][DP].
- **Markdown for LLMs.** Every page has an LLM-friendly Markdown version at its URL plus `.md` [DP].
- **llms.txt.** Whether customer sites generated an `llms.txt` is UNCONFIRMED: [raw 03](../99-method/raw/03-platform-and-workflow.md)
  claims they did, but the docs-platform pages do not say so.

### Hosting
- **Stainless hosting.** Sites were hosted on a `*.stldocs.app` subdomain on Cloudflare, rebuilt on every
  push. They could have a custom domain [DP][DD], and Stainless served a `robots.txt` on `stldocs.app`
  hosts [DH].
- **Self-hosting.** Fork the repo and deploy it to Cloudflare Pages, Vercel, Netlify, GitHub Pages or any other
  static host. Cache headers need tuning on hosts other than Cloudflare [DH].
- **Analytics.** GA4, Google Tag Manager, Plausible, Fathom, Clicky, Matomo, or any other provider [DA].
- **Plan-gated features.** The pricing page lists these docs features with plan-dependent availability [PR]:
  custom domain, AI Markdown rendering, custom JS/CSS, a complete component library, Git as the source of
  truth, AI chat, password-protected docs, and removing "powered by Stainless". The tier for each feature is
  UNCONFIRMED; see [pricing](pricing-and-tiers.md).

## Third-party docs integrations and code samples

- **Snippet output.** `openapi.code_samples` writes SDK usage snippets into a **decorated spec** [DI]:

  | Provider value | Extension written |
  |---|---|
  | `mintlify`, `gitbook`, `bump.sh`, `redocly`, `x-codeSamples` | `x-codeSamples` |
  | `readme` | `x-readme.samples-languages` |
  | `stainless` | `x-stainless-snippets` |

- **Languages.** `openapi.code_sample_languages` picks the languages. By default every configured target is
  on, and curl and PowerShell are off ([config reference](config-reference-readme-openapi-settings.md)).
- **Delivery.** The decorated spec reaches the docs tool in one of three ways [DI][GR]:
  - the GitHub Action output `documented_spec_path`;
  - a hosted, auto-updating "documented spec URL", turned on under Release, then Setup OpenAPI publishing;
  - the [OpenAPI target](targets/openapi.md) repo, which writes `openapi.with-code-samples.yml` and
    `openapi.with-transforms.yml`.
- **Per-provider guides.** Stainless had dedicated guides for ReadMe, Mintlify, GitBook and Bump.sh [DI].
- **Overrides.** Hand-written snippets in `x-stainless-snippets` and `x-stainless-examples` replace the
  generated ones ([OpenAPI extensions](openapi-extensions.md)).

## What disappears with the wind-down

- **Hosting.** `*.stldocs.app` hosting and the Stainless-run build and deploy pipeline [SC].
- **The Stainless API behind SDKJSON.** Stainlex generates SDKJSON locally instead.
- **Stainless-hosted search and docs APIs.** This includes the docs API behind the MCP docs-search tool
  ([MCP](targets/mcp.md)).

## Open items (UNCONFIRMED)

- The SDKJSON file format. No public schema was found.
- The `llms.txt` support mentioned above.
- Password-protected docs and their plan tier.
- How the AI chat backend contract was versioned.
