---
title: Decision log — phase 3, M20 (generated docs site)
count: 10
date: 2026-12-24
---

# Decision log — phase 3, M20

These are the decisions for milestone M20 of **stainlex**, the open-source SDK generator with the full functionality
of Stainless and native `stainless.yml` migration. M20 generates the docs site (F45), with code samples (F36) and the
part of the OpenAPI target (F32) that the samples need. The design is the
[M20 docs design](../07-implementation/phase-3/m20-docs-design-v1.md). The numbering continues the block reserved for
M20 (D220–D229) in the planning pack v2.

**Every entry was ruled overnight on 2026-12-24 by the design agent, under the maintainer's delegation.** The
maintainer reviews them in the morning and may overturn any of them. The maintainer's own fixed rulings are not
reopened here: the output is an Astro/Starlight project, Stainless docs come first, and the Fern/Speakeasy extras are
M21. Each entry says what it costs if wrong.

### D220 — The site renders with stainlex's own Astro runtime, vendored into the site

The generated site does not depend on `@stainless-api/docs`, `@stainless-api/docs-ui` or any other `@stainless-api/*`
or `@stainless/*` package. Stainlex writes its own Astro components and an Astro integration, `stainlexDocs()`, into
`src/stainlex/` of the site as generated files. The runtime is written fresh and carries no React. Like the SDK runtime
files, it is covered by the generated-output exception ([D128](decision-log-phase-2-close.md)).

**Why.** `@stainless-api/docs` lists the unlicensed `@stainless/sdk-json` under its `dependencies`
(`docs-platform@5ae2b1f9:packages/stl-starlight/package.json:73`). That package bundles Stainless's closed generator as
an 8 MB worker, so every site built on it installs closed code. It also lists `@stainless-api/sdk`, the client for the
hosted Stainless API. `@stainless-api/docs-ui` is not blocked by the licence (sdk-json is a type-only devDependency
there). It is blocked by React 19, a beta frozen for 7 months, and props typed from an unlicensed `.d.ts`.
`starlight-openapi` loses per-language pages and Stainless's URLs, so it is named in the guide only as the
no-SDK-pages alternative. The exit later is an MIT `@stainlex/starlight` npm package, which needs a licence ruling. A
scaffold `.gitattributes` marks `src/stainlex/**` as generated, so upgrade churn collapses in pull requests. A runtime vendored into the site is pinned to the generator that wrote it, so it never drifts from the
SDKJSON it reads.

**Cost if wrong.** Medium. The site looks different from Stainless's own renderer. Moving the runtime into an npm
package later is additive: the integration name and its options stay the same.

### D221 — One SDKJSON drives the site; M8 v2's snippet renderer writes every code sample

Core builds one SDKJSON document (M8 v2's seam, in the shape of Stainless's `Spec`) for every enabled target plus
HTTP. It hands that document to the docs and OpenAPI targets through `ITargetWriterContext`. Every snippet comes from
M8 v2's renderer: each enabled SDK target, the CLI when it is enabled, and HTTP as `http.curl` and `http.powershell`.
The docs target never renders code itself.

**Why.** It is one generic seam. The site, the decorated spec and the MCP docs tool all show the same snippet. The
shape matches Stainless's (`snippets` keyed `<lang>.default` / `http.curl`, `custom:<name>`,
`docs-ui/src/routing.ts:50-52`, `docs-ui/src/contexts/docs.tsx:46-67`).

**Seam reconciliation (2026-12-25).**
- M8 718 owns the SDKJSON types (flat `i-sdk-json*.ts`, with `ISdkJson.docs.languages`), the builder in
  `packages/sdk-json`, and the declaration-writer port.
- M8 720 delivers `context.sdkJson: ISdkJson | null` via `isSdkJsonNeeded(model)`.
- M20 writes the TypeScript, Python and Go declaration writers (task 1570) and `http.powershell` (task 1571).

**Cost if wrong.** Medium. If M8 v2's shape changes, the runtime's readers change with it. Only one place reads it.

### D222 — The site is the user's Astro project; stainlex owns only `src/stainlex/` and writes the scaffold once

`targets.docs.output_path` is the root of the site. The docs writer declares the paths it owns (`src/stainlex/`).
`build` swaps only those paths, atomically. The other files the writer produces are a **scaffold**: `package.json`,
`astro.config.mjs`, `tsconfig.json`, `src/content.config.ts`, `src/content/docs/index.mdx` and `.gitignore`. A
scaffold file is written only when it, or an equivalent file, is absent. It is never overwritten or deleted. Under
`--integrate`, scaffold paths are protected after their first commit, as `examples/` already is. A new writer-kit
seam does this: owned paths plus scaffold files. A second seam, the non-language target contract (`ISdkTargetWriter` split), lets
the docs and OpenAPI targets exist without a language profile. M8 v2 task 734 lands it (seam reconciliation,
2026-12-25), and M20 consumes it.

**Mechanism (challenge round).** The owned prefix is committed as a staged per-file sync. Staging and backups live in
the OS temp directory, never under the site, so no directory is renamed under a running dev-server watcher (Windows
EPERM/EBUSY). The scaffold has no `sharp` (`passthroughImageService()`). `docsSiteDependencies` is bumped on every
stainlex minor release.

**Why.** P5. Guides, theme and plugins are the user's. A normal Astro project needs no new concept, and both pinned
customer sites are full custom Astro projects (`Tiger-Data-Docs@693632de:astro.config.ts:146-302`). The alternative,
regenerating the whole site and merging user edits, needs the `--integrate` git workflow on every guide edit.

**Cost if wrong.** Medium. It changes writer-kit's ownership rule (ruling G41) for targets that opt in. SDK targets
keep `ownedPaths: null`, which is today's behaviour.

### D223 — Stainless's URLs and page set: one page per resource and per method, per language

Routes follow Stainless's `generateRoute`: `<base>/[<lang>/]resources/<r>[/subresources/<s>]/methods/<m>`, with HTTP
unprefixed and the default language (`docs-ui/src/routing.ts:124-145, 187-208`). `basePath` defaults to `/api`. It is
an option of the integration in `astro.config.mjs`, not a `stainlex.yml` key. A method that a language skips gets
Stainless's "not available in this language" page, which links to the languages that have it (`sdk.tsx:531-545`).

A guide under `src/content/docs/<basePath>/` raises `Docs/RouteCollision` (Error). With Starlight `locales`, the
reference is root-locale only.

**Why.** A Stainless site that moves over keeps every URL and its search ranking. Parity first.

**Cost if wrong.** Low. Routes come from one function.

### D224 — Search is Starlight's Pagefind, with a language filter on every page

Pagefind is the only built-in search. Every reference page carries `data-pagefind-filter` for `language` and `kind`,
and its Pagefind title names the language. Algolia is available through the official `@astrojs/starlight-docsearch`
plugin, added by the user. Stainlex reads no `PUBLIC_ALGOLIA_*` variables.

**Why.** Pagefind was Stainless's default (docs-stainless research page, `Search.astro`), it needs no service (P8),
and Starlight builds it already. The filter attributes make a language facet in M21 additive.

**Cost if wrong.** Low. Results show each method once per language until M21 adds the facet.

### D225 — Every page has a `.md` twin, and `/llms.txt` lists them

Reference pages and guides both get a twin at `<url>.md`. `/llms.txt` lists the guides and the reference. Above 2,000
reference routes it lists resources only, as Stainless's `detailThreshold` did; below that it lists resources and
methods. `stainlexDocs({ llmsTxt: false })` turns the route off, for a site that uses another plugin, as Tiger Data
does (`Tiger-Data-Docs@693632de:astro.config.ts:199, 302`). `llms-full.txt` is M21.

**Mechanism (challenge round).**
- Guide twins are converted from the rendered HTML in `astro:build:done`, never from `entry.body`, which leaks MDX
  imports and JSX. No root `/[...slug].md` route is injected.
- Twins sit at both `<slug>.md` and `<slug>/index.md` (llmstxt.org).
- With `llmsTxt: false`, `${basePath}/llms.txt` is still served, for `starlight-llms-txt`'s `optionalLinks`.
- Links are absolute when `site` is set; otherwise relative, with a `Base URL:` line.

**Why.** F45 requires twins for every page. Stainless twinned only reference pages, and Fern, Mintlify and GitBook
twin every page.

**Cost if wrong.** Low.

### D226 — `build` builds the docs target; `stainlex docs` is the dev loop; one new key

`targets.docs` is the only new key. It takes only the generic target keys (`output_path`, `skip`, `production_repo`,
`keep_files`). `stainlex build` writes the docs target. Its check installs the site's dependencies, runs `astro build`,
then runs `src/stainlex/verify.mjs`, which checks that every route and every twin exists and that the HTTP snippets
parse. The check runs after the owned paths are swapped. A failure is an Error; the files stay. The new command
`stainlex docs` builds the docs target, starts the site's `dev` script, and rebuilds `src/stainlex/` whenever the
config or spec changes. There is no `docs init`, because the first build writes the scaffold.

**Check (challenge round).**
- The install uses the frozen lockfile (`npm ci`, `pnpm install --frozen-lockfile`, `yarn install --immutable`). A
  plain install runs only when there is no lockfile.
- Install and `astro build` are step `test`, so `--skip-tests` skips them. `verify.mjs` is step `lint`.
- Every step runs with `ASTRO_TELEMETRY_DISABLED=1`.
- `--offline` with no `node_modules` gives `Toolchain/NotFound` (Warning).
- Node below Astro's `engines` floor counts as not found.

**Why.** P11: one command per job, and no docs dialect in `stainlex.yml`. The site's look stays in Starlight's own
options.

**Cost if wrong.** Low. A key can be added later with its reason.

### D227 — Static output, no host files, a guide per host

The site builds to a static `dist/`. The scaffold writes no host-specific file. Stainlex's docs carry one guide each
for GitHub Pages (`withastro/action`), Cloudflare Pages, Netlify, Vercel and any static host or bucket, including
`base` for project subpaths and cache headers. Every generated link respects Astro's `base`.

**Why.** P8: there is no hosted service. Tiger Data needed a post-build pass to prefix hrefs because Stainless's routes
ignored `base` (`Tiger-Data-Docs@693632de:astro.config.ts:50-91`). Stainlex removes that need.

**Cost if wrong.** Low. A host file can join the scaffold later.

### D228 — One version in M20; side-by-side versions move to M21

The site documents the SDK version being built. F45's "several versions side by side" moves to M21, with a dated note
on F45.

**Why.** Parity: Stainless's `versions` read only its first entry, and no version switcher was found (docs-stainless
research page, `loadPluginConfig.ts`). Doing it properly needs archived SDKJSON per version and a switcher, which is
extras work.

**Cost if wrong.** Medium for teams that publish several major versions. They wait for M21.

### D229 — F36 and the F32 subset ship in M20; docs content import moves to M21

M20 builds `targets.openapi` (F32): the unchanged spec, `openapi.with-transforms.yml`, `openapi.with-code-samples.yml`
and `options.files.*.with`. It also builds F36's `x-codeSamples` / `x-readme.samples-languages` / `x-stainless-snippets`
from the same SDKJSON snippets. When `openapi.code_samples` is set without `targets.openapi`, the existing Note now
says how to add the target. Converting Mintlify `docs.json` or Fern `docs.yml` navigation and MDX components is M21.
A forked Stainless docs site moves over once, by following a guide. No compatibility loader is shipped.

**Why.** A Mintlify or ReadMe user keeps their platform and gets stainlex snippets through F36, which is the cheapest
path (migration map §3). Converting docs content is a converter product of its own. Convert once; no permanent shim.

**Cost if wrong.** Medium. Mintlify and Fern docs users wait for M21 to move their content.

## Challenge round outcome

Challenge of 2026-12-24 (`.superpowers/sdd/p3-plans-v2/m20-challenge.md`): 5 UPHOLD, 5 REVISE. The design agent accepted
every REVISE. The parts about seam ownership waited for the M8-to-feature seam reconciliation, and were resolved on
2026-12-25 (`m8-challenge.md`, rows 11–20 and 31).

| D# | Original | Challenge | Final | Why |
|---|---|---|---|---|
| D220 | Vendored React-free runtime; (b) rejected for the closed package | REVISE: wrong reason for (b); weigh `starlight-openapi`; `.gitattributes`; (c) as the exit | Runtime upheld. Reasons corrected; (e) rejected into the guide; `.gitattributes` in the scaffold; (c) is the recorded exit | docs-ui has sdk-json only as a type-only devDependency; parity needs per-language pages |
| D221 | One SDKJSON; M8 v2 renders every sample and decl | REVISE: M8 v2 leaves decls and PowerShell to M20; builder in `packages/sdk-json` | Single SDKJSON upheld. Reconciled 2026-12-25: types and builder are M8 718 (flat files, `packages/sdk-json`, `docs.languages`); delivery is M8 720 (`isSdkJsonNeeded`); decl writers are M20 1570 and PowerShell M20 1571; `ISdkJson` is described from MIT consumers only | The cross-milestone seam reconciliation assigned ports to M8 and implementations to M20 |
| D222 | User's project; owned `src/stainlex/` swapped by directory rename | REVISE: rename staging under `src/` breaks the tsconfig and a Windows watcher | Model upheld. Per-file sync, staging and backups outside the site, no-staging-dir test; `sharp` dropped; churn policy. The contract split goes to M8 734; M20 1544 becomes "adopt 734" | Writer staging was sibling directories with best-effort deletion; renames fail under watched trees on Windows |
| D223 | Stainless routes, `basePath` option | UPHOLD; add a collision diagnostic | Upheld, plus `Docs/RouteCollision`; reference root-locale only | A guide under `basePath` would shadow injected routes |
| D224 | Pagefind with filters | UPHOLD; pull the language pre-filter forward | Upheld; the pre-filter moves into task 1551 (now M) | Stainless's reference search had a current-language facet |
| D225 | Twins from `entry.body`; root guide-twin route | REVISE: MDX leaks; `index.md` form; coexist with `starlight-llms-txt`; link form | All accepted. Twins from HTML at build end, both paths, the reference `llms.txt` kept when off, absolute or relative links | llmstxt.org; `starlight-llms-txt` sees only the docs collection |
| D226 | `<pm> install` + `astro build` in the check | REVISE: lockfile mutation, step mapping, telemetry, offline, engines | All accepted | Astro telemetry is on by default (P8); SDK checks never install into output |
| D227 | Static `dist/`, host guides | UPHOLD | Upheld | Tiger Data's href post-processor |
| D228 | One version | UPHOLD; evaluate `starlight-versions` in M21 | Upheld; noted in the M21 outline | Parity |
| D229 | F32 subset + F36; content import in M21 | UPHOLD; the guide says the decorated file replaces the hosted URL | Upheld; added to task 1560 | F36:45 |

**Seam reconciliation, plan effects (2026-12-25).**
- M20 1545 is deleted in favour of M8 720.
- M20 1558 keeps only its scan spec over M8 726's one guard list, narrowed to `@stainless-api/docs` (not the whole
  scope).
- New tasks 1570 (L) and 1571 (M).
- 31 live tasks.
