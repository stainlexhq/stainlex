---
title: Generate an API docs site
description: "Generate a docs site from your OpenAPI spec with stainlex: an API reference in every SDK language and HTTP, beside guides you write, with search, Markdown pages and llms.txt."
---

# Generate an API docs site

stainlex can write a docs site for your API from its OpenAPI spec. The site has a reference page for every endpoint, in
each of your SDK languages and in plain HTTP, and it holds the guides you write yourself. It is an ordinary
[Astro](https://astro.build) project with the [Starlight](https://starlight.astro.build) theme. You own it, and any
static host can serve it.

- [Write your first site](#write-your-first-site)
- [What stainlex owns, and what is yours](#what-stainlex-owns-and-what-is-yours)
- [Add guides and order the sidebar](#add-guides-and-order-the-sidebar)
- [Search](#search)
- [Markdown pages and llms.txt](#markdown-pages-and-llmstxt)
- [Options](#options)
- [Languages and methods that are missing](#languages-and-methods-that-are-missing)
- [Other docs tools](#other-docs-tools)
- [When something goes wrong](#when-something-goes-wrong)

Next pages: [put the site online](hosting.md), and [move from a Stainless docs site](from-stainless-docs.md).

## Write your first site

You need Node 24 or later, and an OpenAPI spec. This walk-through uses a small one, so you can follow it from an empty
folder. With a spec of your own, start at step 2.

**1. Save a spec** as `openapi.yml`:

```yaml
openapi: 3.1.0
info: { title: Bookshop, version: 1.0.0 }
servers: [{ url: https://api.bookshop.example }]
security: [{ apiKey: [] }]
paths:
  /books:
    get:
      summary: List books
      operationId: listBooks
      responses:
        '200':
          description: The books.
          content:
            application/json:
              schema: { type: array, items: { $ref: '#/components/schemas/Book' } }
  /books/{id}:
    get:
      summary: Get a book
      operationId: getBook
      parameters:
        - { name: id, in: path, required: true, schema: { type: string, example: book_123 } }
      responses:
        '200':
          description: The book.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Book' }
components:
  securitySchemes:
    apiKey: { type: http, scheme: bearer }
  schemas:
    Book:
      type: object
      required: [id, title]
      properties:
        id: { type: string, description: The ID of the book., example: book_123 }
        title: { type: string, example: Emma }
```

**2. Let stainlex write its config.** The command reads the spec and writes `stainlex.yml` and
`.stainlex/workspace.json`:

```sh
npx @stainlex/cli init --org Bookshop --target typescript --target python
```

Already have a `stainlex.yml`? Skip this step.

**3. Turn the docs site on.** In `stainlex.yml`, add one line under `targets`:

```yaml
targets:
  # typescript and python stay as they are
  docs: {}
```

In `.stainlex/workspace.json`, say where the site goes. Paths in this file are relative to the file itself, so `../docs`
is the folder `docs` of your project:

```json
{
  "openapi_spec": "../openapi.yml",
  "stainless_config": "../stainlex.yml",
  "targets": {
    "typescript": { "output_path": "../sdks/typescript" },
    "python": { "output_path": "../sdks/python" },
    "docs": { "output_path": "../docs" }
  }
}
```

**4. Write the site, and install its packages.** The first run writes the files, says that the packages are missing, and
exits with code 1. `stainlex docs` never installs anything itself:

```sh
npx @stainlex/cli docs
cd docs
npm install
cd ..
```

pnpm and Yarn work too. Commit the lockfile that the install writes.

**5. Serve it:**

```sh
npx @stainlex/cli docs
```

Open `http://localhost:4321/`. The reference is at `/api/`. Leave the command running: when you change the spec or
`stainlex.yml`, it writes the reference again and the page reloads. Press Ctrl+C to stop it.

**6. Build the files you deploy:**

```sh
cd docs
npm run build
```

The finished site is in `docs/dist/`. To look at it, run `npm run preview`. To check it, run
`node src/stainlex/verify.mjs dist`: it says which reference pages are missing and which HTTP samples do not parse, and it
exits with code 1 when it finds any. When it finds no PowerShell 7, it prints a `toolMissing` line and checks the rest.

Then [put it online](hosting.md).

**`stainlex build` does steps 4 and 6 in one go.** It writes the site together with your SDKs, installs the site's packages,
builds the site and checks it. That needs the network and about 200 MB of disk, and it writes a lockfile when there is none.
The first install can take several minutes. To leave it out:

- `stainlex build --skip-tests` writes the site and does not install or build it. It skips your SDKs' tests too.
- `stainlex build --target typescript --target python` builds only the targets you name, so it does not touch the site.

## What stainlex owns, and what is yours

| Path in the site | Whose | What happens to it |
|---|---|---|
| `src/stainlex/` | stainlex's | Written again on every run. Do not edit it |
| `astro.config.mjs`, `package.json`, `tsconfig.json`, `src/content.config.ts`, `src/content/docs/index.mdx`, `public/favicon.svg`, `.gitignore`, `.gitattributes`, `.prettierignore` | yours | Written once, on the first run, and never changed again |
| everything else, such as `src/content/docs/` and `public/` | yours | Never touched |

- **Commit the whole site**, `src/stainlex/` included. Your host then needs only Node, not stainlex. Pull requests stay
  readable, because `.gitattributes` marks the folder as generated.
- **The reference changes only when you run `stainlex docs` or `stainlex build`.** After a change to the spec, run one of
  them, then commit the new `src/stainlex/`.
- **An edited file in `src/stainlex/` stops the next run**, so that your edit is not lost. The message names the file.
  Copy out what you want to keep, delete everything in the folder except `stainlex-files.json`, and run the command
  again. Keep formatters out of the folder; the `.prettierignore` that stainlex writes does so for Prettier.
- **A starter file you delete stays deleted.** To get one back, delete its line from `scaffoldFiles` in
  `src/stainlex/stainlex-files.json` and run the command again.
- **An image in a description of your spec is loaded from its own host** by every reader of the page, so use images of a
  host you trust.
- **If you stop using stainlex,** you keep a working Astro project.

## Add guides and order the sidebar

A guide is a Markdown or MDX file in `src/content/docs/`. Its path is its address: `src/content/docs/get-started.md` is
served at `/get-started/`.

```md
---
title: Get started
description: Make your first request.
---

Install the SDK, then read the [API reference](/api/).
```

Do not put guides in `src/content/docs/api/`, or name one `api.md`. The reference is served there, and the site refuses to
build with `Docs/RouteCollision`. Move the guide, or move the reference with [`basePath`](#options).

The sidebar lists every guide by itself, with the reference first. To choose the order, set `sidebar` in
`astro.config.mjs`. The entry with the label `stainlex:api` stands for the reference, and stainlex puts the reference in
its place. Starlight requires a `link` on that entry, but nothing uses it:

```js
starlight({
  title: 'Bookshop',
  plugins: [stainlexDocs()],
  sidebar: [
    'get-started',
    { label: 'stainlex:api', link: '/' },
    { label: 'More', items: ['index'] },
  ],
}),
```

Without that entry, the reference comes first. The rest is Starlight's: see its guides to the
[sidebar](https://starlight.astro.build/guides/sidebar/) and to
[colours, fonts and the logo](https://starlight.astro.build/guides/customization/). The icon in
the browser's tab is `public/favicon.svg`: replace it with your own.

## Search

Search works with no set-up. It covers the guides and the reference, and it runs in the reader's browser over an index
that the build writes. There is no index while `stainlex docs` serves the site, so try search on a built site, with
`npm run preview`.

On a reference page, search starts with that page's language and with your guides. The reader can change the filter.

To use [Algolia DocSearch](https://docsearch.algolia.com) instead, add Starlight's own plugin:

```sh
npm install @astrojs/starlight-docsearch
```

```js
import starlightDocSearch from '@astrojs/starlight-docsearch';

starlight({
  title: 'Bookshop',
  plugins: [
    stainlexDocs(),
    starlightDocSearch({
      appId: 'YOUR_APP_ID',
      apiKey: 'YOUR_SEARCH_API_KEY',
      indices: ['YOUR_INDEX_NAME'],
    }),
  ],
}),
```

Use Algolia's search-only key, because every reader can see it. Algolia crawls your published site and builds the index;
stainlex does not send it anything.

## Markdown pages and llms.txt

AI tools read Markdown better than HTML, so the built site has both.

- **Every page is also a Markdown file**, at two addresses: `/get-started/` is also at `/get-started.md` and
  `/get-started/index.md`. Reference pages have theirs while `stainlex docs` runs; guides get theirs in the build.
- **`/llms.txt` lists the site**: your guides, then the HTTP reference, then a link to the overview of each SDK
  language. From 2,000 entries on, it lists resources without their methods.
- **`/api/llms.txt` lists the reference alone.**
- **Set `site`** in `astro.config.mjs`, and the links in both files are full addresses. Without it they start with `/`.

To let the [starlight-llms-txt](https://github.com/delucis/starlight-llms-txt) plugin write `/llms.txt`, turn stainlex's
off and link the reference's file. That plugin needs `site`:

```js
site: 'https://docs.example.com',
integrations: [
  starlight({
    title: 'Bookshop',
    plugins: [
      stainlexDocs({ llmsTxt: false }),
      starlightLlmsTxt({
        optionalLinks: [
          { label: 'API reference', url: 'https://docs.example.com/api/llms.txt' },
        ],
      }),
    ],
  }),
],
```

## Options

`stainlexDocs()` takes two options, in `astro.config.mjs`:

| Option | Default | What it does |
|---|---|---|
| `basePath` | `'/api'` | Where the reference is served. The starter home page links to `/api/`: change that link too |
| `llmsTxt` | `true` | Writes `/llms.txt` for the whole site. With `false`, only the one under `basePath` is written |

The title, the theme, the languages of your guides, redirects and everything else are options of Astro and Starlight.
There is no other key in `stainlex.yml`.

## Languages and methods that are missing

The site documents HTTP and each SDK target you enabled: TypeScript, Python and Go.

- **A method you left out of one SDK** with `skip: [python]` keeps its page in the Python reference. The page says that
  the method is not in the Python SDK and links to the languages that have it.
- **A method that stainlex cannot write in one language yet** is left out of that language alone, and keeps its page there in
  the same way. One `Unsupported/Skipped` warning per language names what was left out. You do not have to add `skip`.
- **A whole language is missing only when stainlex cannot write the client or the package of that SDK.** An
  `Unsupported/Skipped` warning says so, and `stainlex lint` gives the reason.
- **Not shown yet:** the commands of the [command-line tool](../../targets/cli.md), webhook events, and more than one version
  of the API. The
  [target support matrix](../../targets/support-matrix.md) lists every gap.

## Other docs tools

### You want no SDK pages

If your readers need only the HTTP API, the community plugin
[starlight-openapi](https://starlight-openapi.vercel.app) renders a spec in a Starlight site, without stainlex:

```sh
npm install starlight-openapi
```

```js
import starlightOpenAPI, { openAPISidebarGroups } from 'starlight-openapi';

starlight({
  title: 'Bookshop',
  plugins: [starlightOpenAPI([{ base: 'api', schema: '../openapi.yml' }])],
  sidebar: ['get-started', ...openAPISidebarGroups],
}),
```

### You stay on Mintlify, ReadMe, Redocly, Bump.sh or GitBook

stainlex writes a copy of your spec with an SDK sample on every endpoint, which these tools show. Add both keys to
`stainlex.yml`, with `readme` in place of `mintlify` for ReadMe:

```yaml
openapi:
  code_samples: mintlify
targets:
  openapi: {}
```

Then add `"openapi": { "output_path": "../openapi" }` under `targets` in `.stainlex/workspace.json`. `stainlex build`
writes `openapi.with-code-samples.yml` there. Give your docs tool that file in place of your spec.

## When something goes wrong

| What you see | What to do |
|---|---|
| `There is no docs site to serve` | Add `docs: {}` under `targets` in `stainlex.yml` |
| `The docs target has no output path` | Add `targets.docs.output_path` to `.stainlex/workspace.json` |
| `its packages are not installed` | Run `npm install` in the site's folder, then the command again |
| `Refusing to write to docs` | A file in `src/stainlex/` was changed. See [above](#what-stainlex-owns-and-what-is-yours) |
| `Docs/RouteCollision` | A guide has an address where the reference is served. Move it |
| `Docs/DependencyOutdated` | The site's `package.json` holds an older package than the reference needs. Run the install command in the message |
| `npm install` reports vulnerabilities | Do not run `npm audit fix --force`: it installs an older Astro, and the site breaks. The packages it names run only while the site is built, not on the site itself |
| The Python or Go pages are gone | Read the `Unsupported/Skipped` warning, or run `stainlex lint`. See [above](#languages-and-methods-that-are-missing) |

The command itself is on its [reference page](../../cli/commands/docs.md).
