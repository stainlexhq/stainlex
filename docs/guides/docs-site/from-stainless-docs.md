---
title: Move from a Stainless docs site
description: "Move a Stainless Docs Platform site to stainlex: what to change in astro.config, which option replaces which, what has no counterpart, and how old links keep working."
---

# Move from a Stainless docs site

A site made with the Stainless Docs Platform is an Astro and Starlight project that you own. A
[stainlex docs site](index.md) is one too. So you keep the project, your guides and your domain, and replace only the part
that draws the API reference. It takes one change to `astro.config.ts` and one to `package.json`.

**The docs site is a preview**, as [the guide](index.md) says. Try the move on a branch.

**Where the facts about Stainless come from.** Stainless's own docs pages now redirect to the
[announcement of its acquisition](https://www.anthropic.com/news/anthropic-acquires-stainless) (checked on 2026-12-26).
This page uses the archived [configuration page](https://web.archive.org/web/20260907000321/https://www.stainless.com/docs/docs-platform/configuration/)
of 2026-09-07 (read on 2026-12-26), marked **[C]** below, and the public
[source of the platform](https://github.com/stainless/docs-platform/tree/5ae2b1f9b416db2ebb18d3ad3308c95580ec51f4) (read
on 2026-12-24), marked **[S]**. The move below was tried on a small site with this shape, not on a customer's site.

## Move the site

**1. Bring your Stainless config over first.** If the project still has a `stainless.yml`, follow
[Stainless SDK migration guide](../../cli/quickstarts/migrate-from-stainless.md). At the end you have a `stainlex.yml` and
a `.stainlex/workspace.json`.

**2. Point stainlex at the site.** Add `docs: {}` under `targets` in `stainlex.yml`. In `.stainlex/workspace.json`, give
the folder that holds `astro.config.ts`, relative to the workspace file. For a site in the folder `site`:

```json
"targets": {
  "docs": { "output_path": "../site" }
}
```

Keep the other targets that are in the file.

**3. Write the reference:**

```sh
npx @stainlex/cli docs
```

It adds `src/stainlex/` and the starter files you do not have. It keeps your `astro.config.ts`, `package.json`, home page
and guides, and a `Docs/ScaffoldKept` note names them. A `Docs/DependencyOutdated` warning lists the packages the site
still needs. The command then exits with code 1, because they are not installed yet.

**4. Swap the packages.** In the site's folder, remove Stainless's packages. Then add the ones that the warning lists,
with the versions it gives:

```sh
npm uninstall @stainless-api/docs @stainless/sdk-json
npm install <the packages from the warning>
```

Remove any other `@stainless-api/` package, and React if only Stainless used it.

**5. Change `astro.config.ts`.** Starlight takes the place of `stainlessDocs()`, and stainlex's plugin goes inside it:

```ts
// before
import { stainlessDocs } from '@stainless-api/docs';

export default defineConfig({
  integrations: [
    stainlessDocs({
      title: 'Bookshop',
      apiReference: { stainlessProject: 'bookshop' },
    }),
  ],
});
```

```ts
// after
import starlight from '@astrojs/starlight';
import { defineConfig, passthroughImageService } from 'astro/config';

import { stainlexDocs } from './src/stainlex/index.ts';

export default defineConfig({
  image: { service: passthroughImageService() },
  integrations: [
    starlight({
      title: 'Bookshop',
      plugins: [stainlexDocs()],
    }),
  ],
});
```

Astro sends usage data unless you turn it off. stainlex's own starter config does that with one line above the export:
`process.env.ASTRO_TELEMETRY_DISABLED ??= '1';`.

**6. Look at it, build it, check it:**

```sh
npx @stainlex/cli docs
```

Stop it with Ctrl+C. Then, in the site's folder:

```sh
npm run build
node src/stainlex/verify.mjs dist
```

The last command exits with code 1 when a reference page is missing.

**7. Keep old links working.** The addresses of reference pages are the same: `/api/` for HTTP, `/api/python/` for a
language, then `resources/<name>/methods/<name>/`. Two things to do:

- Stainless's TypeScript pages could also be reached under `/api/node/`. Add your host's rule from
  [the hosting guide](hosting.md) that sends them to `/api/typescript/`.
- Compare the old site's sitemap with the new one. A page name comes from the resource and method names in your config,
  so an address changes only where such a name did.

## Options of `apiReference`

| Stainless option | On a stainlex site |
|---|---|
| `stainlessProject` [C] | Remove it. The reference comes from your spec and `stainlex.yml` |
| `apiKey`, `STAINLESS_API_KEY` [C] | Remove it, from your host's secrets too. Nothing asks a server |
| `basePath`, default `/api` [C] | `stainlexDocs({ basePath: '/api' })`, with the same default |
| `llmsTxt.disabled` [S] | `stainlexDocs({ llmsTxt: false })` |
| `llmsTxt.description`, `llmsTxt.detailThreshold` [S] | No counterpart. The threshold is 2,000 entries, Stainless's default |
| `excludeLanguages` [C] | No counterpart. The site shows every SDK target you enabled |
| `defaultLanguage`, default HTTP [C] | No counterpart. The site opens on HTTP |
| `versions` [C] | No counterpart yet. The site documents one version |
| `highlighting.themes` [C] | Starlight's [`expressiveCode.themes`](https://starlight.astro.build/reference/configuration/#expressivecode) |
| `breadcrumbs`, `expandResources`, `contentPanel.layout`, `propertySettings` [C] | No counterpart. The layout is fixed. The sidebar opens the resource you are in |
| `contextMenu`, with its links to AI chats [S] | No counterpart. Every page has a Markdown copy at its address plus `.md` |
| `experimentalRequestBuilder` [S] | No counterpart. A reader cannot send a request from the page |
| `experimentalPrerender` [S] | Remove it. Every page is built ahead |
| your own code that loads or changes the SDK data [S] | No counterpart. Change `stainlex.yml` or the spec |

## Options of `stainlessDocs`

| Stainless option | On a stainlex site |
|---|---|
| `title`, `logo`, `description`, `tagline`, `head`, `defaultLocale`, `customCss`, `tableOfContents`, `editLink`, `favicon`, `locales`, `lastUpdated`, `pagination`, `expressiveCode` [S] | The same option of `starlight()`. Stainless passed them on unchanged |
| `sidebar` [S] | The same option of `starlight()`. In place of the reference's generated entries, write `{ label: 'stainlex:api', link: '/' }` |
| `experimental.starlightCompat`, for `components`, `plugins`, `pagefind` and `routeMiddleware` [S] | Give them to `starlight()` directly |
| `tabs`, `header.layout`, `header.links` [C] | No counterpart. Use sidebar groups, or replace Starlight's header [component](https://starlight.astro.build/guides/overriding-components/) |
| `fonts` [S] | Starlight's [custom fonts](https://starlight.astro.build/guides/customization/#custom-fonts) |
| `ogImage` [S] | No counterpart |
| `disableCredits` [S] | Remove it. The site shows no credit |
| `experimental.aiChat` [S] | No counterpart. stainlex has no AI chat |
| `experimental.enableClientRouter` and the other experimental switches [S] | No counterpart |

## Everything else

- **Guides** in `src/content/docs/` are ordinary Starlight pages and stay as they are, unless they import something from
  Stainless.
- **Stainless's Mintlify-style components** (`Accordion`, `Card`, `Columns`, `Frame`, `Tabs` and others) [S] have no
  counterpart. Use [Starlight's components](https://starlight.astro.build/components/using-components/), or copy your own
  into the site. A page that still imports the old ones stops the build.
- **Search.** Stainless used Algolia when its keys were set, and Pagefind otherwise [S]. stainlex uses Pagefind, and
  Algolia is [a plugin you add](index.md#search).
- **Hosting on `stldocs.app`** has no counterpart, because stainlex hosts nothing. Choose [a host](hosting.md).
- **The hosted copy of your spec with code samples**, which Mintlify, ReadMe and others read, will be replaced by a file
  that you commit or host yourself. stainlex [does not write that file yet](index.md#other-docs-tools).

## Can I keep Stainless's site and change only the data?

That is not supported. Stainless's integration has a hook where a site can supply the data itself [S], but we have not
tried to feed it from stainlex. The site would also keep installing `@stainless/sdk-json`, which names no licence on
[npm](https://www.npmjs.com/package/@stainless/sdk-json), and it would build only for as long as npm serves Stainless's
packages.
