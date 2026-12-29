---
title: Docs sites and code samples, Mintlify
sources:
  - https://www.mintlify.com/docs/quickstart
  - https://www.mintlify.com/docs/organize/settings.md
  - https://www.mintlify.com/docs/organize/settings-api.md
  - https://www.mintlify.com/docs/api-playground/overview
  - https://www.mintlify.com/docs/api-playground/openapi-setup
  - https://www.mintlify.com/docs/ai/llmstxt
  - https://www.mintlify.com/docs/api/static-export/overview.md
  - https://www.mintlify.com/docs/llms.txt
  - https://www.mintlify.com/docs/integrations/sdks/speakeasy
  - https://www.mintlify.com/pricing
  - https://github.com/mintlify/guides/blob/b72514292f6772f9d766e1b446aa473d77eb5275/docs.json
  - https://github.com/mintlify/starter
retrieved: 2026-12-24
---

# Docs sites and code samples, Mintlify

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records **Mintlify**, a hosted docs platform that is a
common target for Stainless's `code_samples: mintlify`. It is competitor research for phase 3
([P11, P12](../01-principles/principles.md)). Stainlex's docs output is [F45](../02-spec/f45-docs-site.md)
and its code samples are [F36](../02-spec/f36-code-samples.md). Matrix: [docs-comparison](docs-comparison.md).

All URLs retrieved 2026-12-24. Paraphrased, not quoted.

## What it generates

A hosted docs site at `<subdomain>.mintlify.site` or a custom domain, built from a Git repo. It has:

- MDX guides;
- API pages generated from OpenAPI or AsyncAPI, with an interactive playground;
- an AI assistant, `llms.txt`, Markdown twins and an MCP server;
- a web editor with an AI agent (https://www.mintlify.com/docs/llms.txt).

## Setup and config files

- **`docs.json`** is the one config file and marks the project root. It replaces the deprecated
  `mint.json`; the `mint` CLI upgrades old projects (https://www.mintlify.com/docs/organize/settings.md).
- **Required fields:** `name`, `theme`, `colors.primary` and `navigation`. Everything else is optional.
- **Navigation** is groups, pages, tabs, anchors, dropdowns, versions and languages. A page is an MDX
  file referenced by path without its extension.
- A real example: `mintlify/guides@b7251429:docs.json` (MIT, pinned as
  `test/reference/mintlify-guides-b7251429`). It sets `$schema`, `theme: willow`, `name`, `colors`
  (primary, light, dark), `favicon`, `fonts`, `style` (a CSS file) and `navigation.groups[]` with
  `group` and `pages`.

### `api` settings in `docs.json` (https://www.mintlify.com/docs/organize/settings-api.md)

| Key | Values / meaning |
|---|---|
| `api.openapi` | A path or URL, a list of them, or `{source, directory, overlays}`. **Overlays are applied natively** |
| `api.asyncapi` | Same forms for AsyncAPI |
| `api.playground.display` | `interactive` (default), `simple`, `none`, or `auth` (only for logged-in readers) |
| `api.playground.proxy` | Boolean: route try-it requests through Mintlify |
| `api.playground.credentials` | Boolean: send cookies/credentials |
| `api.params.expanded`, `api.optional`, `api.url` | Parameter display |
| `api.examples.languages` | Snippet languages shown |
| `api.examples.defaults` | `required` or `all` parameters in examples |
| `api.examples.prefill`, `api.examples.autogenerate` | Prefill the playground; turn generated samples on or off |
| `api.mdx.auth.method` | `bearer`, `basic`, `key` or `cobo`, for MDX-defined endpoints |

- **Navigation `openapi` field.** It can also sit on a tab, anchor or group, pointing at a spec path or
  HTTPS URL (https://www.mintlify.com/docs/api-playground/openapi-setup).
- **Hidden endpoints.** `x-hidden` and `x-excluded` hide endpoints from the docs.
- **Download.** `contextual.options: ["download-spec"]` adds a spec download and publishes
  `/.well-known/api-catalog`.

### Least-brain-work teardown (first live docs)

1. `npm i -g mint` (Node 22.20 or later, not 25).
2. `mint new <dir> --theme <t>` (or connect a repo at mintlify.com/start).
3. Add `"openapi": "openapi.yaml"` to a navigation group in `docs.json`.
4. `mint dev` to preview on localhost:3000; `mint validate` and `mint broken-links` to check.
5. Push to the production branch (GitHub app deploy), or `mint deploy` without an account.

Concepts: `docs.json`, navigation tree, theme. Keys: four required. This is the simplest config of the
vendors reviewed.

## API reference features

- **Generated pages.** One page per endpoint and webhook, with parameters, request and response
  examples, and anchor links per parameter (https://www.mintlify.com/docs/api-playground/overview).
- **Playground.** It sends requests and renders responses, including images, audio, video and streamed
  output. JSON bodies have form and raw views. There is a proxy toggle, and auth fields come from the
  spec's security schemes.
- **Snippets.** Generated per `api.examples.languages`. `x-codeSamples` in the spec is shown in the
  same switcher, which is how Speakeasy and Stainless samples appear
  (https://www.mintlify.com/docs/integrations/sdks/speakeasy). Mintlify does not generate SDKs itself.
- **MDX endpoint pages** can be hand-written, with `openapi:` front-matter. The exact front-matter form
  is UNCONFIRMED here; there is a migration guide from MDX API pages to OpenAPI navigation.

## Guides, search and AI

- **Guides.** MDX with components: `Accordion`, `Card`, `Columns`, `Tabs`, `CodeGroup`, `Update`,
  `Badge`, `Frame` and callouts. Stainless shipped a compatibility layer for several of these (see
  [docs-stainless](docs-stainless.md)).
- **Search.** Built in, semantic plus keyword, with an agent search endpoint at `/.well-known/search`.
- **Assistant.** AI chat, Pro and above.
- **`llms.txt` and Markdown** (https://www.mintlify.com/docs/ai/llmstxt):
  - `/llms.txt` (also `/.well-known/llms.txt`) is generated in navigation order. It splits into
    `/_llms/*` sub-indexes above 100,000 characters.
  - `/llms-full.txt` holds every page's Markdown. Fully authenticated sites do not get it.
  - Links point to `.md` twins, and HTML pages advertise them with `rel="alternate"; type="text/markdown"`.
  - An MCP server card is advertised in the `Link` header.

## Versioning and changelog

- Versions and languages are navigation levels in `docs.json`. A version marked hidden can break search,
  per a help article.
- The changelog is an MDX page using the `<Update>` timeline component. There is no API-diff changelog.

## Theming

Named themes (`mint`, `willow` and others), `colors`, `fonts`, `logo`, `favicon`, `background`, and a
custom `style` CSS file. Custom JS/CSS plan gating is UNCONFIRMED.

## Hosting, self-hosting and pricing

- **Hosted.** `*.mintlify.site`, custom domain, preview deployments (Pro), EU hosting (Enterprise).
- **Self-hosting.** Enterprise lists it. There is also a **static export API**: an async job returns a
  presigned bundle of plain HTML/CSS/JS, with page URLs rewritten to `.html`, hostable on any CDN
  (https://www.mintlify.com/docs/api/static-export/overview.md). Its plan tier is UNCONFIRMED. A
  "headless docs with Astro" guide uses Mintlify as the CMS behind a custom frontend.
- **Pricing** (https://www.mintlify.com/pricing):
  - Free: $0, with a custom domain.
  - Pro: $450/month billed annually ($540 monthly). It adds the assistant (10,000 credits a month),
    password protection and previews.
  - Enterprise: quoted. It adds SSO/JWT auth, self-hosting and EU hosting.

## Licence and lock-in

- The renderer is closed. The CLI package is on npm; its licence is UNCONFIRMED. The starter template
  `mintlify/starter` is MIT.
- Content is MDX plus `docs.json`. The lock-in is Mintlify components and navigation semantics; the
  static export lowers the hosting lock-in.

## Migrating away

The files to carry over are:

- `docs.json` (navigation, versions, redirects, colours);
- `**/*.mdx` guides;
- the OpenAPI files named under `api.openapi` or navigation `openapi`;
- `style.css`;
- `snippets/`.

A Starlight port needs `docs.json` navigation mapped to the Starlight sidebar, plus shims for the
Mintlify MDX components; Stainless's `mintlify-compat` set is a precedent. Mintlify itself publishes
importers *from* Docusaurus, ReadMe, Fern and Confluence, so migration is a competitive lever in this
market.
