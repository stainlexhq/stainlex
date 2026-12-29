---
title: Docs sites and code samples, Fern
sources:
  - https://buildwithfern.com/learn/docs/getting-started/overview
  - https://buildwithfern.com/learn/docs/getting-started/quickstart
  - https://buildwithfern.com/learn/docs/configuration/site-level-settings
  - https://buildwithfern.com/learn/docs/api-references/api-explorer
  - https://buildwithfern.com/learn/docs/api-references/sdk-snippets
  - https://buildwithfern.com/learn/docs/configuration/changelogs
  - https://buildwithfern.com/learn/docs/configuration/versions
  - https://buildwithfern.com/learn/docs/customization/search
  - https://buildwithfern.com/learn/docs/ai-features/markdown
  - https://buildwithfern.com/learn/docs/self-hosted/overview
  - https://github.com/fern-api/fern
  - https://github.com/dabbott/fern-platform
  - https://blog.postman.com/postman-acquires-fern/
  - https://documentation.ai/blog/fern-pricing
  - https://www.mintlify.com/docs/migration/fern.md
retrieved: 2026-12-24
---

# Docs sites and code samples, Fern

Stainlex is an open-source SDK generator that rebuilds the full functionality of Stainless. It imports an existing `stainless.yml` once, with `stainlex init`, and reads `stainlex.yml` from then on. This page records **Fern Docs**, the hosted docs product of Fern
(owned by Postman), as competitor research for phase 3 ([P11, P12](../01-principles/principles.md)).
Stainlex's own docs output is [F45](../02-spec/f45-docs-site.md), and its code samples are
[F36](../02-spec/f36-code-samples.md). Matrix: [docs-comparison](docs-comparison.md).

All URLs retrieved 2026-12-24. Paraphrased, not quoted.

## Context

- **Ownership.** Postman announced it had acquired Fern on 2026-01-08; the product and brand were to
  continue (https://blog.postman.com/postman-acquires-fern/).
- **Open source has stopped.** The `fern-api/fern` repo (Apache-2.0) now opens with a banner saying the
  project is no longer maintained and pointing to sign-up on buildwithfern.com (GitHub README).
- **The docs renderer is closed.** `fern-api/fern-platform` returns 404. A public fork from 2025-04
  (`dabbott/fern-platform`, Apache-2.0) shows the renderer was a **Next.js** app
  (`packages/fern-docs/bundle/package.json` depends on `next` 15.3 canary). Whether the upstream is now
  private, and whether it is still Next.js, is UNCONFIRMED.

## What it generates

A hosted docs site at `<subdomain>.docs.buildwithfern.com` or a custom domain:

- an API reference from OpenAPI, AsyncAPI, gRPC or OpenRPC, with an API Explorer (try-it);
- MDX guides, a component library and reusable snippets;
- changelogs with RSS, versions and products;
- search, Ask Fern (AI chat), an MCP server and Markdown access for agents;
- auth, RBAC and localisation (https://buildwithfern.com/learn/docs/getting-started/overview).

## Setup and config files

Everything lives in a `fern/` folder (https://buildwithfern.com/learn/docs/getting-started/quickstart):

| File | Role |
|---|---|
| `fern/fern.config.json` | `organization` (must match the dashboard org) and `version` (pins the CLI) |
| `fern/docs.yml` | The site manifest: `instances`, `navigation`, branding and settings |
| `fern/generators.yml` | `api.specs` points at OpenAPI files; specs may instead be listed in `docs.yml` |
| `sdk-config.yml` | SDK settings (newer flow; legacy projects keep them in `generators.yml`) |
| `fern/versions/*.yml` | One navigation file per docs version |
| `pages/*.mdx` | Guides, referenced from `navigation` with `page:` and `path:` |
| `changelog/` folder | One dated Markdown file per entry |

**Top-level `docs.yml` keys** (https://buildwithfern.com/learn/docs/configuration/site-level-settings):
`title`, `favicon`, `default-language`, `logo`, `colors`, `redirects`, `remote-paths`, `navbar-links`,
`background-image`, `typography`, `layout`, `theme`, `settings`, `landing-page`, `metadata`,
`global-theme`, `header`, `footer` (custom React), `profiles`, `instances`, `page-actions`, `analytics`,
`integrations`, `ai-search`, `agents` (includes the `llms.txt` settings), `check`, `experimental`.
`navigation`, `tabs`, `versions` and `products` are documented on separate pages.

### Least-brain-work teardown (first live docs)

1. `npm install -g fern-api`.
2. `fern init --docs`. It writes `docs.yml`, `fern.config.json`, `.gitignore` and `pages/welcome.mdx`.
3. `fern init --openapi path/to/openapi.yml`, then add `- api: API Reference` to `navigation`.
4. `fern docs dev` for a local preview with hot reload.
5. Publish with `fern generate --docs`, after `fern login` (or `FERN_TOKEN` in CI). Alternatively,
   `fern generate --docs --guest` publishes with no account to `temp-<id>.docs.buildwithfern.com`, and
   `fern claim` later moves the site into an org (CLI 5.182.0 or later).

Concepts: org, instance URL, navigation tree, API entry. Keys: about five. The guest publish is the
lowest-friction first deploy of any vendor reviewed.

## API reference features

- **Language switcher.** A language dropdown per endpoint; `default-language` sets the default for SDK
  and HTTP snippets.
- **SDK snippets** (https://buildwithfern.com/learn/docs/api-references/sdk-snippets):
  - Generated from **Fern-built SDKs only**, in TypeScript, Python, Java, Go, Ruby, C#, PHP and the Fern CLI.
  - Configured under the `api:` navigation entry as `snippets:`, with a package name per language
    (Maven coordinate for Java, repo URL for Go) and an optional `version`.
  - Once set, SDK snippets **replace** HTTP snippets.
  - Snippets are **dynamic**: the code updates as readers edit parameters in the explorer. This can be
    turned off for static examples.
  - A hand-written sample for the same language wins. The page does not name `x-codeSamples`;
    whether Fern reads it is UNCONFIRMED.
  - If snippets are missing, the CLI warns and publishes without them.
- **API Explorer** (https://buildwithfern.com/learn/docs/api-references/api-explorer):
  - Requests go through Fern's proxy, `proxy.ferndocs.com`, which only forwards to hosts in the spec or in
    `settings.explorer-proxy-hosts`. `settings.disable-explorer-proxy` sends requests straight from the
    browser.
  - **Auth in try-it.** It uses the spec's security schemes, with a dropdown when there are several.
    Credentials stay in `sessionStorage`. For logged-in readers, **API key injection** fills keys in,
    and OAuth2 lets them pick scopes. Client credentials use `playground.oauth`.
  - **Environments.** A dropdown of servers (named with `x-fern-server-name`), narrowed with
    `playground.environments`. Users can edit the URL, but a host not on the allowlist gets a 403.
  - **Off switch.** `x-fern-explorer` turns the explorer off globally or per endpoint.
  - There are also WebSocket and (beta) Kafka playgrounds.

## Guides, search and AI

- **Guides.** MDX with a component library, custom React components, reusable snippets and a web
  editor.
- **Search.** Algolia DocSearch. API results can be filtered by API type, HTTP method, status code and
  availability, and endpoint paths and parameter names are searchable
  (https://buildwithfern.com/learn/docs/customization/search).
- **Ask Fern.** AI chat inside the search box, with filters per product and version.
- **`llms.txt` and `.md` twins** (https://buildwithfern.com/learn/docs/ai-features/markdown):
  - `/llms.txt` indexes the site.
  - Adding `.md` or `.mdx` to any page URL returns Markdown, including API reference pages.
  - `Accept: text/markdown` works too.
  - `/changelog.md` aggregates the 20 newest entries.
  - Protected sites require a JWT in a `FERN_TOKEN` header.
  - `llms-full.txt` is UNCONFIRMED on this page.

## Versioning and changelog

- **Versions** (https://buildwithfern.com/learn/docs/configuration/versions):
  - `versions:` in `docs.yml` lists a `display-name` and a `path` to a `fern/versions/<v>.yml` holding
    that version's navigation and tabs.
  - The default version gets unversioned URLs; the others get a slug.
  - Each version can carry an `availability` label: `deprecated`, `ga`, `stable` or `beta`.
- **Changelog** (https://buildwithfern.com/learn/docs/configuration/changelogs):
  - A flat `changelog/` folder with one `.md`/`.mdx` file per entry, named by date (several date formats).
  - Each `##` heading becomes a card; tags come from front-matter or `<ChangelogTags>`.
  - Feeds at `.rss`, `.atom` and `.json`.
  - These are hand-written release notes, not an API diff.

## Theming and customisation

`colors`, `logo`, `typography`, `layout`, `theme` and `global-theme`, plus custom CSS/JS and React
`header`/`footer`. Custom CSS/JS/React is reported as Enterprise-only on the current pricing
(secondary source, below).

## Hosting, self-hosting and pricing

- **Hosted.** `*.docs.buildwithfern.com`, a custom domain or a subpath; preview links with
  `fern generate --docs --preview`.
- **Self-hosting** (https://buildwithfern.com/learn/docs/self-hosted/overview):
  - Enterprise only.
  - Delivered as a Docker image, `fernenterprise/fern-self-hosted`, pulled with a Fern-issued token;
    the user mounts their `fern/` folder.
  - Supported: the reference, explorer, snippets, search, versions, `llms.txt`, auth/RBAC and changelogs.
  - Not supported: analytics, Ask Fern, OAuth and SSO.
  - Air-gapped operation is UNCONFIRMED.
- **Pricing** (UNCONFIRMED: buildwithfern.com/pricing did not render, so these are secondary sources).
  Reported tiers are a Free plan (custom domain, explorer, a small Ask Fern credit allowance) and a quoted
  Enterprise plan (SSO, custom CSS/JS/React, self-hosting)
  (https://documentation.ai/blog/fern-pricing). Earlier, there were published Basic ($400/month) and Pro
  ($1,000/month) docs tiers.

## Licence and lock-in

- The renderer is closed and the CLI repo is unmaintained; publishing needs Fern's service (or a
  licensed Docker image).
- Content is portable: MDX plus YAML navigation. The lock-in is in Fern-specific MDX components,
  `docs.yml` navigation semantics and the Fern-SDK-only snippets.

## Migrating away

The files to carry over are:

- `fern/docs.yml` (navigation, versions, products, redirects);
- `fern/versions/*.yml`;
- the `pages/**/*.mdx` guides;
- `changelog/*.md`;
- the OpenAPI files named in `generators.yml`.

Mintlify publishes a Fern migration guide that converts MDX, `docs.yml` navigation, products, versions
and components (https://www.mintlify.com/docs/migration/fern.md). That is evidence that the structure is
mechanical to translate. Stainlex would need:

- a `docs.yml` navigation to Starlight sidebar mapper;
- shims for Fern MDX components;
- the changelog folder mapped to a dated content collection.
