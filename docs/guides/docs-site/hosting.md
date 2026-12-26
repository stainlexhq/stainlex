---
title: Host your API docs site
description: "Put the docs site that stainlex wrote online: GitHub Pages, Cloudflare Pages, Netlify, Vercel or a static bucket, with the address settings, cache headers, redirects and size limits for each."
---

# Host your API docs site

`npm run build` turns [your docs site](index.md) into plain files in `dist/`. Any host for static files can serve them.
This page has the settings for five.

The hosts' settings and limits below are from their own
documentation, read on 2026-12-26 and linked in each section. They can change, so check the page before you rely on a
number.

- [Before you deploy](#before-you-deploy)
- [GitHub Pages](#github-pages)
- [Cloudflare Pages](#cloudflare-pages)
- [Netlify](#netlify)
- [Vercel](#vercel)
- [A static bucket](#a-static-bucket)
- [How large the site gets](#how-large-the-site-gets)

## Before you deploy

These six points are the same for every host. The examples have the site in the folder `docs` of your repository.

**1. Commit the site**, with `src/stainlex/` and the lockfile. The host runs only the site's own build, so it needs Node
22.23.4 or later and no stainlex. When the spec changes, run `stainlex docs` on your machine and commit what it wrote.

**2. Tell Astro the address**, in `astro.config.mjs`:

```js
export default defineConfig({
  site: 'https://docs.example.com',
  // the rest of the file stays as it is
});
```

`site` gives full links in `llms.txt` and turns the sitemap on.

**3. Set `base` only when the site is not at the root of its address**, as on `https://acme.github.io/bookshop-docs/`:

```js
  site: 'https://acme.github.io',
  base: '/bookshop-docs',
```

The reference, the sidebar and `llms.txt` then use the base by themselves. **Links you write in a guide do not:** write
the address `/bookshop-docs/api/`, not `/api/`. A link that starts with `/` in a description of your spec gets the
base on the web page, but not in the page's Markdown copy, so use a full address there.

**4. Know what may be cached.** The name of every file in `_astro/` holds a hash of its content, so a browser may keep
such a file for ever. Every other file keeps its name when its content changes, so a browser must ask again each time.
The headers below say exactly that.

**5. Moving from a Stainless docs site?** Its TypeScript pages could also be reached under `/api/node/`. stainlex serves
them under `/api/typescript/` only. Each section below has one rule that sends the old addresses on. Leave the rule out
if your site is new. With a `base` or another `basePath`, change both paths in it.

**6. A strict content security policy breaks the theme and the search.** The pages load nothing from another host, but
Starlight puts inline scripts in each one, so `script-src 'self'` alone is not enough: allow inline scripts too.

## GitHub Pages

**Address.** A project's site is served below the name of its repository, so set `site` and `base` as in point 3. With a
domain of your own, set `site` to it, leave `base` out, and save the domain's name in `public/CNAME`.

**Build.** In the repository's settings, under Pages, choose GitHub Actions as the source. Then add
`.github/workflows/docs.yml`:

```yaml
name: docs
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: withastro/action@v6
        with:
          path: docs
  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v5
```

`path` is the site's folder. The action finds the package manager by the lockfile and runs the `build` script.

**Cache headers.** GitHub Pages has no setting for them.

**Old `/api/node/` addresses.** GitHub Pages has no redirect rules. It shows the site's 404 page for an address it does
not know, so a script on that page can send the reader on. Add it to `starlight()` in `astro.config.mjs`:

```js
starlight({
  title: 'Bookshop',
  plugins: [stainlexDocs()],
  head: [
    {
      tag: 'script',
      content:
        "if (location.pathname.includes('/api/node/')) location.replace(location.href.replace('/api/node/', '/api/typescript/'));",
    },
  ],
}),
```

This works for people in a browser. A search engine or a tool still gets a 404 for the old address.

**Limits.** 1 GB for the published site, 10 minutes for a deployment, and 100 GB of traffic a month as a soft limit.

Sources: [Astro on GitHub Pages](https://docs.astro.build/en/guides/deploy/github/),
[withastro/action](https://github.com/withastro/action),
[GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

## Cloudflare Pages

**Address.** Set `site` to your `pages.dev` address or your own domain. Leave `base` out.

**Build.** Connect the repository and choose the Astro preset:

| Setting | Value |
|---|---|
| Root directory | `docs` |
| Build command | `npm run build` |
| Build output directory | `dist` |

To choose the Node version, set the variable `NODE_VERSION`, or add a `.nvmrc` file to the site's folder.

**Cache headers.** Pages already tells browsers to ask again for every file. For the files with a hash, add
`public/_headers`:

```text
/_astro/*
  Cache-Control: public, max-age=31536000, immutable
```

**Old `/api/node/` addresses.** Add `public/_redirects`:

```text
/api/node/* /api/typescript/:splat 301
```

**Limits.** 20,000 files on the Free plan and 100,000 on the paid ones, 25 MiB for one file, and 20 minutes for a build.
The number of files is the limit a large API meets first: see [how large the site gets](#how-large-the-site-gets).

Cloudflare recommends Workers over Pages for new projects. The same `dist/` works there, and Workers reads the same
`_redirects` file; Astro's guide has the set-up.

Sources: [build settings](https://developers.cloudflare.com/pages/configuration/build-configuration/),
[Node version](https://developers.cloudflare.com/pages/configuration/build-image/),
[headers](https://developers.cloudflare.com/pages/configuration/headers/),
[redirects](https://developers.cloudflare.com/pages/configuration/redirects/),
[default caching](https://developers.cloudflare.com/pages/configuration/serving-pages/),
[limits](https://developers.cloudflare.com/pages/platform/limits/),
[Astro on Cloudflare](https://docs.astro.build/en/guides/deploy/cloudflare/).

## Netlify

**Address.** Set `site` to your `netlify.app` address or your own domain. Leave `base` out.

**Build, cache headers and old addresses** are all in `netlify.toml`, in the root of the repository:

```toml
[build]
  base = "docs"
  command = "npm run build"
  publish = "dist"

[[headers]]
  for = "/_astro/*"
  [headers.values]
    Cache-Control = "public, max-age=31536000, immutable"

[[redirects]]
  from = "/api/node/*"
  to = "/api/typescript/:splat"
  status = 301
```

`publish` is read from the `base` folder, so this publishes `docs/dist`. This `base` is Netlify's folder setting, not
Astro's `base`. Netlify already tells browsers to ask again for every other file, and its own cache is renewed by each
deployment. To choose the Node version, add a `.nvmrc` file to the site's folder.

**Limits.** The pages we read name no limit on the number of files. Check your plan's build minutes and traffic.

Sources: [netlify.toml](https://docs.netlify.com/build/configure-builds/file-based-configuration/),
[headers](https://docs.netlify.com/manage/routing/headers/),
[redirects](https://docs.netlify.com/manage/routing/redirects/redirect-options/),
[caching](https://docs.netlify.com/build/caching/caching-overview/),
[Node version](https://docs.netlify.com/build/configure-builds/available-software-at-build-time/).

## Vercel

**Address.** Set `site` to your `vercel.app` address or your own domain. Leave `base` out.

**Build.** Import the repository and set Root Directory to `docs`. Vercel recognises Astro and needs no adapter and no
other setting. It takes the Node version from `engines` in the site's `package.json`, which stainlex already wrote.

**Cache headers and old addresses** go in `docs/vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "headers": [
    {
      "source": "/_astro/(.*)",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }]
    }
  ],
  "redirects": [
    { "source": "/api/node/(.*)", "destination": "/api/typescript/$1", "permanent": true }
  ]
}
```

Keep the `(.*)` form. Vercel's `:path*` form does not match an address that ends in `/`, as the site's addresses do.
By default Vercel tells browsers to ask again for every file.

**Limits.** 45 minutes for a build. There is no fixed limit on the number of built files, but Vercel says that a build
with about 100,000 files may not finish in that time. A deployment from the command line may upload 15,000 source files,
and 100 MB on the Hobby plan or 1 GB on Pro.

Sources: [Astro on Vercel](https://docs.astro.build/en/guides/deploy/vercel/),
[vercel.json](https://vercel.com/docs/project-configuration/vercel-json),
[default cache header](https://vercel.com/docs/caching/cache-control-headers),
[Node versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions),
[limits](https://vercel.com/docs/limits).

## A static bucket

The example is Amazon S3 with CloudFront in front of it. Other buckets work the same way: upload `dist/`, serve
`index.html` for a folder, and show `404.html` for an address that does not exist.

**Address.** Set `site` to your domain, and leave `base` out. To serve the site below a path, set `base` to that path and
upload into a folder of the same name.

**Build and upload,** with your bucket's name in place of `my-docs-bucket`:

```sh
cd docs
npm ci
npm run build
aws s3 sync dist/_astro s3://my-docs-bucket/_astro --cache-control "public, max-age=31536000, immutable"
aws s3 sync dist s3://my-docs-bucket --delete --exclude "_astro/*" --cache-control "public, max-age=0, must-revalidate"
```

The order matters: the new pages need the new `_astro/` files. The second command deletes pages that are gone, and leaves
`_astro/` alone, so a reader with an old page open keeps its files.

**Folders and old addresses.** CloudFront does not look for `index.html` in a folder by itself. Add this function to the
distribution, as a CloudFront Function on viewer requests:

```js
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  if (uri.startsWith('/api/node/')) {
    return {
      statusCode: 301,
      statusDescription: 'Moved Permanently',
      headers: { location: { value: uri.replace('/api/node/', '/api/typescript/') } },
    };
  }
  if (uri.endsWith('/')) {
    request.uri = uri + 'index.html';
  } else if (!uri.split('/').pop().includes('.')) {
    request.uri = uri + '/index.html';
  }
  return request;
}
```

In the distribution's error pages, answer 403 and 404 with `/404.html` and the status 404.

**Without CloudFront,** S3's own website endpoint serves `index.html` for folders, but only over plain HTTP. Its
redirection rule for the old addresses is:

```json
[
  {
    "Condition": { "KeyPrefixEquals": "api/node/" },
    "Redirect": { "ReplaceKeyPrefixWith": "api/typescript/", "HttpRedirectCode": "301" }
  }
]
```

**Limits.** None that a docs site meets.

Sources: [aws s3 sync](https://docs.aws.amazon.com/cli/latest/reference/s3/sync.html),
[index.html in a CloudFront Function](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/example_cloudfront_functions_url_rewrite_single_page_apps_section.html),
[S3 redirection rules](https://docs.aws.amazon.com/AmazonS3/latest/userguide/how-to-page-redirect.html),
[S3 website endpoints](https://docs.aws.amazon.com/AmazonS3/latest/userguide/WebsiteEndpoints.html).

## How large the site gets

- **Pages.** Each language, HTTP included, has one page for every method and every resource, and an overview. An API with
  400 methods in 100 resources, in TypeScript, Python, Go and HTTP, has 2,004 reference pages.
- **Files.** Each reference page is four files: the web page, two Markdown copies and a search record. Those 2,004 pages
  make about 8,000 files. At about 5,000 pages you pass the 20,000 files of Cloudflare's Free plan.
- **One page's size.** A resource's page holds all of its models, at about 6.5 KB of HTML each. 300 models in one resource,
  such as `$shared`, make a page of about 2 MB. Move models to the resources they belong to if a page gets too heavy.
- **`sdk.json`.** This is the data of the reference, in `src/stainlex/`, which you commit. 500 methods in 100 resources, in
  TypeScript, Python, Go and HTTP, make a file of 27 MB (0.7 MB compressed). GitHub refuses a file over
  [100 MB](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github).
- **Build time.** Those 2,004 pages took between two and four and a half minutes to build on a busy Windows laptop. Your
  host's machine will differ.

To make the site smaller, enable fewer SDK targets, or leave methods out with `skip`.
