---
title: Moving from Mintlify and ReadMe — docs platforms and what reaches stainlex.yml
sources:
  - https://www.mintlify.com/docs/organize/settings-api (retrieved 2026-12-24)
  - https://www.mintlify.com/docs/api-playground/code-examples (retrieved 2026-12-24)
  - https://www.mintlify.com/docs/api-playground/customize-endpoint-pages (retrieved 2026-12-24)
  - https://www.mintlify.com/docs/api-playground/openapi-setup (retrieved 2026-12-24)
  - https://www.mintlify.com/docs/customize/upgrade-theme (retrieved 2026-12-24)
  - https://www.mintlify.com/docs/migration/fern (retrieved 2026-12-24)
  - https://www.mintlify.com/docs/migration/readme (retrieved 2026-12-24)
  - https://buildwithfern.com/learn/cli-api-reference/cli-reference/general-commands (retrieved 2026-12-24)
  - https://buildwithfern.com/post/migrate-from-mintlify-to-fern (retrieved 2026-12-24)
  - https://docs.readme.com/main/docs/openapi-extensions (retrieved 2026-12-24)
  - https://github.com/readmeio/rdme (README, retrieved 2026-12-24)
  - https://github.com/mintlify/guides/blob/b72514292f6772f9d766e1b446aa473d77eb5275/docs.json (retrieved 2026-12-24; pinned as test/reference/mintlify-guides-b7251429)
  - ../02-spec/f45-docs-site.md
  - ../02-spec/f36-code-samples.md
retrieved: 2026-12-24
---

# Moving from Mintlify and ReadMe

Mintlify and ReadMe are documentation platforms, not SDK generators. A team arriving from them brings an
OpenAPI spec, a docs configuration and a tree of MDX or Markdown pages, but **almost no SDK configuration**.
So an importer for them writes a thin `stainlex.yml` (organisation, spec, code-sample settings) and hands
everything else to the docs track ([F45](../02-spec/f45-docs-site.md), phase 5), whose config shape is not yet
designed. This page lists what each platform stores, maps the few concepts that touch the
`stainless.yml` / `stainlex.yml` vocabulary on the [key mapping](key-mapping.md) pages, and records what
cannot map. Under [D166](../06-decisions/decision-log-phase-3-v2.md) the importer writes `stainlex.yml`.
Evidence: the docs cited and the pinned `docs.json` of `mintlify/guides@b7251429`.

The strongest link between these platforms and stainlex already exists: Stainless's
`openapi.code_samples` key writes SDK snippets into the spec in the shape Mintlify (`x-codeSamples`) and
ReadMe (`x-readme`) read, and stainlex honours it ([F36](../02-spec/f36-code-samples.md)). A Mintlify or
ReadMe customer can therefore keep their docs platform and add stainlex SDKs, which is the lowest-effort
path ([P11](../01-principles/principles.md)).

---

## 1. Mintlify: the files

| File | What it holds | Importer action |
|---|---|---|
| `docs.json` | The required site config: `$schema`, `theme`, `name`, `colors`, `logo`, `favicon`, `fonts`, `navigation` (groups, pages, tabs, anchors, versions, products), `navbar`, `footer`, `seo`, `redirects`, integrations, and `api` | Read `name` and `api`; everything else listed for the docs track |
| `mint.json` | The older config file. Fern's converter still reads it (`fern init --mintlify PATH_TO_MINT_CONFIG` converts "based on the `mint.json` file", Fern general commands, retrieved 2026-12-24) | Same as `docs.json`. The exact field renames between the two formats are UNCONFIRMED; the importer accepts both names |
| `*.mdx` pages | Content, with frontmatter (`title`, `description`, and `openapi: "<METHOD> <path>"` to bind a page to an operation) | Not imported into config; listed. `openapi:` frontmatter tells the importer which operations are documented |
| `api.openapi` files (in repo or by URL) | The spec, plus optional `overlays` | Spec → workspace `openapi_spec`; overlays → `openapi.transforms` as on [from Fern §3](from-fern-v1.md) |
| `x-mint` in the spec | Per-operation page metadata, extra MDX content, playground expansion, parameter pills | Docs-only; ignored by generation with one Note listing the count |
| `x-codeSamples` in the spec | Hand-written or SDK-generated snippets shown on endpoint pages | Stainlex can own these: with `openapi.code_samples.mintlify` set, it writes them ([F36](../02-spec/f36-code-samples.md)) |
| `style.css`, custom React components, `snippets/` | Theme and components | Docs track |

Pinned example: `mintlify/guides` `docs.json` has `theme: willow`, a `name`, colours, fonts, a stylesheet,
four navigation groups of plain pages, a GitHub navbar link, logo, footer socials and one SEO meta tag. It has
**no `api` block**, so an import yields only `organization.name: Mintlify Guides` and a docs-track list: a
correct, nearly empty result that tells the user stainlex needs a spec.

### Mintlify concept map

| Mintlify | Maps directly | Maps with a transform | Cannot map (report) |
|---|---|---|---|
| `name` | `organization.name` | | |
| `api.openapi` (string, array, or `{source, directory, overlays}`) | One path → workspace `openapi_spec` | Overlays → `openapi.transforms`; `directory` is a docs output location, dropped with a Note | Several specs: one config each, or an Error until multi-spec is decided |
| `api.examples.languages` | | → `openapi.code_sample_languages` (names normalised, for example `javascript` → `typescript` only when the TS SDK is meant; UNCONFIRMED language-name table) | Languages with no stainlex target: Note |
| `api.examples.autogenerate: false` | | With `openapi.code_samples.mintlify`, stainlex's snippets become the only examples | |
| `api.mdx.auth.method` (`bearer`, `basic`, `key`) and `api.mdx.auth.name` (corrected 2026-12-25: Mintlify keeps auth under `api.mdx`, per https://www.mintlify.com/docs/organize/settings-api, retrieved 2026-12-25; it configures the MDX playground only, so the importer treats it as docs-only) | | | Docs-only: Note; never written to `security_schemes` |
| `api.playground`, `api.params`, `api.mdx`, `api.url` | | | Docs-only: Note |
| `navigation`, `tabs`, `redirects`, `theme`, `colors`, `logo`, `fonts`, `navbar`, `footer`, `seo`, integrations | | | Out of scope for SDK config; listed for F45 |
| Mintlify Speakeasy integration (spec URL from Speakeasy's registry) | | | Note: replace the URL with the stainlex-annotated spec |

---

## 2. ReadMe: the files

ReadMe is hosted; its source of truth is the ReadMe project, reached through the `rdme` CLI or a project
export. `rdme` covers `openapi` (validate, upload and conversion), `docs`, `reference`, `custompages`,
`changelog` and `glossary` upload or export, and authenticates with a project API key, saved locally by
`rdme login` (rdme README, retrieved 2026-12-24). Mintlify's own ReadMe guide recommends a native ZIP or
GitHub export over scraping, because the scraper cannot see private pages or the source OpenAPI file
(https://www.mintlify.com/docs/migration/readme, retrieved 2026-12-24).

| Item | What it holds | Importer action |
|---|---|---|
| OpenAPI file uploaded with `rdme openapi` | The spec | Workspace `openapi_spec` (user exports it first) |
| `x-readme` in the spec | `code-samples`, `samples-languages`, `explorer-enabled`, `proxy-enabled`, `headers`, `samples-enabled`, `metrics-enabled`, ordering flags; older top-level forms such as `x-explorer-enabled`, `x-proxy-enabled` | See map below |
| `x-default` on parameters | Default value shown in ReadMe's explorer | Docs-only; Note |
| Guides, recipes, custom pages, changelog (export) | Content | Docs track |
| `.github/workflows/*` running `rdme` | Sync on push | Listed; keep if the user stays on ReadMe for docs |
| `README_API_KEY` secret (name by convention; UNCONFIRMED) | Auth | Keep while ReadMe is used |

### ReadMe concept map

| ReadMe | Maps directly | Maps with a transform | Cannot map (report) |
|---|---|---|---|
| `x-readme.samples-languages` | | ← written by stainlex from `openapi.code_samples.readme` (the [config map](key-mapping-config.md) says it writes this field); on import, the languages become `openapi.code_sample_languages` | |
| `x-readme.code-samples` | | Existing hand-written samples are kept; stainlex adds its own beside them (UNCONFIRMED merge order) | |
| `x-readme.headers` | | Static headers → `client_settings.default_headers` when the user confirms they are API headers, not docs-only | |
| `x-readme.explorer-enabled`, `proxy-enabled`, `samples-enabled`, `metrics-enabled`, ordering flags, `x-default` | | | Docs-only: one Note with the count |
| Project versions | | | One config per spec version; listed |

---

## 3. What the docs platforms' own migration stories teach

- **Mintlify** publishes per-source checklists (Docusaurus, ReadMe, GitBook, Fern, Document360, manual) built
  around a scraper and agent-assisted conversion. Its Fern guide inventories `docs.yml`, MDX, assets,
  snippets, `fern.config.json`, specs and `generators.yml`, then gives a navigation concept table
  (https://www.mintlify.com/docs/migration/fern, retrieved 2026-12-24). It converts content; it does not
  touch SDK generation.
- **Fern** ships one-command converters, `fern init --mintlify <mint config>` and
  `fern init --readme <site URL>`, then a manual pass for components and assets; its blog stresses an
  up-front URL inventory and a redirect map checked by `fern check`
  (https://buildwithfern.com/post/migrate-from-mintlify-to-fern, retrieved 2026-12-24).
- Lesson for stainlex: **do not build a docs converter in the SDK importer.** The valuable, cheap step is to
  keep the user's docs platform working and feed it stainlex snippets (F36). A docs-site importer belongs to
  F45, and URL preservation (redirect map from the old sitemap) is its first acceptance test.

---

## 4. Summary for the importer

| Source | Writes to `stainlex.yml` | Hands to the docs track | Asks the user |
|---|---|---|---|
| Mintlify | `organization.name`, spec path, `openapi.code_sample_languages`, `openapi.code_samples.mintlify`, transforms from overlays | Navigation, theme, pages, `x-mint` | "Which targets?" (none are implied) |
| ReadMe | spec path, `openapi.code_sample_languages`, `openapi.code_samples.readme` | Guides, recipes, custom pages | "Export the spec from ReadMe"; "Which targets?" |

Both imports end with zero SDK targets unless the user names them. M19 should decide whether the importer
asks interactively, defaults to TypeScript and Python, or writes `targets: {}` with an Error explaining the
next step.
