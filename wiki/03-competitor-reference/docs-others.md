---
title: Docs sites and code samples, other vendors
sources:
  - https://readme.com/pricing
  - https://docs.readme.com/main/docs/bi-directional-sync
  - https://github.com/readmeio/rdme
  - https://scalar.com/pricing
  - https://scalar.com/scalar/scalar-docs/getting-started
  - https://github.com/scalar/scalar
  - https://redocly.com/pricing
  - https://github.com/Redocly/redoc
  - https://github.com/Redocly/redocly-cli
  - https://github.com/PaloAltoNetworks/docusaurus-openapi-docs
  - https://docs.bump.sh/help/
  - https://github.com/bump-sh/cli
  - https://gitbook.com/docs/api-references/openapi
  - https://www.speakeasy.com/blog/choosing-a-docs-vendor
retrieved: 2026-12-24
---

# Docs sites and code samples, other vendors

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page briefly covers six more docs tools: **ReadMe, Scalar,
Redocly, the Docusaurus OpenAPI plugin, Bump.sh and GitBook**. Four of them are `openapi.code_samples`
targets in Stainless ([F36](../02-spec/f36-code-samples.md)). It is competitor research for phase 3
([P11, P12](../01-principles/principles.md)). Matrix: [docs-comparison](docs-comparison.md).

All URLs retrieved 2026-12-24. Paraphrased, not quoted. Brief by design: anything not checked on a
first-party page is UNCONFIRMED.

## ReadMe

- **Generates.** A hosted developer hub with guides, an API reference with "Try It", a changelog,
  recipes and custom pages. Its differentiator is **API usage metrics and request logs** tied to the
  reader's own keys ("Request History", 24 hours on every plan, extended logs as a paid add-on)
  (https://readme.com/pricing).
- **Setup.** The `rdme` CLI (MIT) and a GitHub Action upload OpenAPI files and validate them
  (`rdme openapi validate`). `rdme@10+` targets "ReadMe Refactored" (https://github.com/readmeio/rdme).
- **Git sync.** Bi-directional with GitHub, GitLab or Bitbucket Cloud. Guides, reference, custom pages,
  recipes and changelogs are Markdown files with `title` and `summary` front-matter, ordered by
  `_order.yaml` files per category. Each ReadMe version syncs to a branch of the same name; changelog
  entries go to `main` (https://docs.readme.com/main/docs/bi-directional-sync). MDX support on that page
  is UNCONFIRMED.
- **Code samples.** Reads `x-readme.samples-languages`; Stainless writes that for `code_samples: readme`
  ([F36](../02-spec/f36-code-samples.md)). Speakeasy has a `style: readme` option.
- **AI.** `llms.txt`, `.md` page links, an agent search endpoint and an MCP server are advertised.
  Ask AI is on every plan.
- **Versions.** One published version on Starter; unlimited on Pro.
- **Pricing.** Starter $0, Pro $250/month (annual), Enterprise quoted.
- **Lock-in and exit.** A closed SaaS, but Git sync gives a full Markdown mirror plus the OpenAPI files.

## Scalar

- **Generates.**
  - The open-source **API reference renderer** `@scalar/api-reference`, with a built-in API client
    (try-it), from the MIT monorepo `scalar/scalar`.
  - The hosted **Scalar Docs** product (guides plus reference).
  - Its own **SDK generator** on paid plans.
- **Open packages useful to stainlex** (MIT, monorepo `packages/`):
  - `api-reference` and `api-client` (embeddable try-it);
  - `snippetz` (HTTP-client snippet generation);
  - `openapi-to-markdown`;
  - `openapi-parser`;
  - `themes`.
- **Setup.** `scalar.config.json` (a `scalar` version field, `info.title`, `navigation.routes[]` with
  `type` and `filepath`), driven by the CLI: `npx @scalar/cli project preview | check-config | create |
  publish --slug <s>`, and `auth login`. Guides are Markdown or MDX. There is GitHub sync and preview
  deploys (https://scalar.com/scalar/scalar-docs/getting-started).
- **Code samples.** Imports Speakeasy's combined spec. Reads `x-codeSamples` (Speakeasy vendor matrix,
  https://www.speakeasy.com/blog/choosing-a-docs-vendor).
- **Pricing.**
  - Free: hosted OpenAPI docs, no subdomain.
  - Pro: $150/month ($125 yearly). Adds a custom domain and Git sync.
  - Business: $600/month ($500 yearly). Adds subpath hosting.
  - Enterprise: quoted.
  - Publishing a Docs site needs a paid plan after the trial (https://scalar.com/pricing).
- **Lock-in.** Low for the renderer (MIT, self-hostable as a static page or a framework plugin). The
  hosted Docs product is SaaS. Scalar also powers GitBook's "test it" block (below).

## Redocly

- **Generates.** Redoc CE (MIT, `Redocly/redoc`) renders a static three-panel reference from one OpenAPI
  file. The commercial platform adds guides, try-it, multiple APIs, an AI assistant and an MCP server
  (https://redocly.com/pricing).
- **Setup.** `redocly.yaml` plus `redocly-cli` (MIT): `lint`, `bundle` and `build-docs` (command names
  from the CLI repo; the details are UNCONFIRMED here).
- **Code samples.** `x-codeSamples` (Redoc is where that extension originated: UNCONFIRMED on a
  first-party page).
- **Try-it.** "Try OpenAPI and GraphQL requests right on the page" is on every current plan.
- **Pricing.**
  - Pro: $249/month (3 projects).
  - Scale: $729/month.
  - Enterprise: quoted.
  - Older plans (Redoc, Revel, Reef, Realm) are closed to new sign-ups.
  - Self-hosting is not listed; Enterprise offers single-tenant.
- **Differentiator.** **API governance**: linting rules and bundling in the same toolchain as the docs.

## Docusaurus OpenAPI plugin (`docusaurus-plugin-openapi-docs`)

- **Generates.** MDX files committed into a Docusaurus v3 site: `*.api.mdx` per operation,
  `*.info.mdx`, `*.tag.mdx`, optional schema pages, and a `sidebar.ts`. Written by the
  `gen-api-docs` command (https://github.com/PaloAltoNetworks/docusaurus-openapi-docs).
- **Config** (in `docusaurus.config`): `specPath`, `outputDir`, `sidebarOptions` (for example
  `groupPathsBy`), `version`, and `versions` (each with `specPath`, `outputDir`, `label`). Generate with
  `gen-api-docs:version`, which updates `versions.json`.
- **Try-it.** A browser "Try it" panel. Auth persists in `localStorage`, `sessionStorage` or not at all
  (`authPersistence`). Credentials are masked in snippets by default.
- **Snippets.** Generated per language, and shows `x-codeSamples`. `hideGeneratedSnippets` hides the
  generated ones when custom samples exist. The generator library behind it is UNCONFIRMED.
- **Licence.** MIT, fully self-hosted static. Zero lock-in.
- **Differentiator.** The **generated reference is ordinary MDX in the repo**, reviewable in pull
  requests. This is the closest existing analogue to stainlex's "files you own" stance.

## Bump.sh

- **Generates.** Hosted reference docs from OpenAPI and AsyncAPI, grouped into **hubs**, with an API
  Explorer, Markdown, Ask AI, custom domains and MCP servers (https://docs.bump.sh/help/).
- **Setup.** `bump` CLI (MIT): `bump deploy <file> --doc <slug> --token <t>`, `--branch` for branches,
  folder deploys into a hub; `bump preview`, `bump diff`, `bump overlay` (https://github.com/bump-sh/cli).
- **Differentiator.** An **API changelog computed from spec diffs**: every deploy is compared, and
  breaking changes are flagged. `bump diff` runs in CI on pull requests.
- **Code samples.** A custom code samples page exists. Stainless writes `x-codeSamples` for
  `code_samples: bump.sh`. Pricing was not checked (UNCONFIRMED).

## GitBook

- **Generates.** A general docs product with OpenAPI blocks: operation and schema blocks can sit inside
  any page, or reference pages are generated per operation or tag (https://gitbook.com/docs/api-references/openapi).
- **Setup.**
  - A spec gets a slug, from an upload, a URL (re-fetched every 6 hours), Git, CI, or
    `gitbook openapi publish`.
  - `--preview` stages a version without making it live.
  - A new version that fails validation never replaces the live one.
  - Git-synced specs get a `GitBook / Changes` pull-request check listing changed operations and schemas.
- **Try-it.** The "test it" feature is powered by Scalar. URL-based specs need CORS for the docs domain.
- **AI.** `llms.txt`, plus a `.md` twin for every page.
- **Differentiator.** API blocks embedded in prose, and the spec-change check on pull requests. Git Sync
  file details (`.gitbook.yaml`, `SUMMARY.md`) are UNCONFIRMED on the page read.

## Cross-cutting observations

- **Common hand-off format.** Every vendor here reads `x-codeSamples` (ReadMe its own `x-readme` form).
- **Markdown for agents is table stakes.** `llms.txt` and `.md` twins are now offered by ReadMe,
  GitBook, Mintlify, Fern and Stainless.
- **Spec diffs.** Bump.sh and GitBook both turn spec changes into a changelog or pull-request check.
- **Open-source building blocks.** Scalar's MIT packages and the Docusaurus plugin show that a
  self-hosted reference with try-it is achievable without a SaaS.
