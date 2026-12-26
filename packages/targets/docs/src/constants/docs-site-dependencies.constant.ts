import type { IDocsSiteDependencies } from '../interfaces/i-docs-site-dependencies.ts';

/**
 * The versions of Astro and Starlight a generated docs site (F45) is built with, exact, as the spike of
 * 2026-12-25 (task 1541) proved them.
 *
 * @remarks
 * Declared once here. The seed (`tools/seed-docs-site-cache.mjs`) renders its manifest from this object, CI
 * hashes this file into the seed's cache key, and the docs writer (task 1552) writes the same versions into
 * the scaffold's `package.json`, so a changed version re-seeds and re-generates together.
 *
 * Both versions are the newest that were at least seven days old on the spike date (the repository's
 * `minimumReleaseAge`): Astro 7.5.3 and Starlight 0.43.4 came out on 2026-12-21. Starlight 0.43.3 depends on
 * `@astrojs/mdx` `^8.0.3` and wants `@astrojs/markdown-satteri` `^0.4`, but `@astrojs/mdx` 8.2.x wants `^0.5`;
 * `mdxRendering` holds `@astrojs/mdx` at 8.1.6 and its peer at 0.4.10. As direct dependencies they reach npm and pnpm,
 * in a workspace too, where pnpm reads no `overrides` of a site's own; Yarn 1 also needs the scaffold's `resolutions`.
 *
 * `guideConversion` is the stack that writes the Markdown twin of every guide page from its built HTML (the runtime's
 * `lib/guide-twins.ts`, task 1550). Each is the newest release, all older than seven days.
 *
 * `descriptionRendering` is the stack that turns a description of the user's spec into sanitised HTML at build time
 * (the runtime's `lib/description-html.ts`, task 1549), together with `unified` and `remark-gfm` above. Each is the
 * newest release, all MIT and older than seven days; `remark-parse` is the version `remark-gfm` already resolves to.
 *
 * `sharp` is not listed, but it is installed: it is an optional dependency of Astro. The site does not use it, as the
 * scaffold sets `image.service` to `passthroughImageService()`.
 *
 * Bump these to the latest Starlight minor on every stainlex minor release, regenerate the seed lockfile, and
 * rerun the docs e2e (task 1564). Release runbook: task 1561.
 *
 * Regenerate `tools/seeds/docs-site-pnpm-lock.yaml`: in an empty directory outside the checkout, write the
 * `package.json` and `pnpm-workspace.yaml` that `renderDocsSiteManifest` and `renderDocsSiteWorkspace`
 * (`tools/seed-docs-site-cache.mjs`) render, run `pnpm install --lockfile-only`, and copy the resulting
 * `pnpm-lock.yaml` over the committed one. The seed spec fails while the two disagree.
 */
export const docsSiteDependencies: IDocsSiteDependencies = {
  astro: '7.5.2',
  starlight: '0.43.3',
  guideConversion: {
    'rehype-parse': '9.0.1',
    'rehype-remark': '10.0.1',
    'remark-gfm': '4.0.1',
    'remark-stringify': '11.0.0',
    unified: '11.0.5',
  },
  descriptionRendering: {
    'rehype-raw': '7.0.0',
    'rehype-sanitize': '6.0.0',
    'rehype-stringify': '10.0.1',
    'remark-parse': '11.0.0',
    'remark-rehype': '11.1.2',
  },
  mdxRendering: { '@astrojs/markdown-satteri': '0.4.10', '@astrojs/mdx': '8.1.6' },
};
