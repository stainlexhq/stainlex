import { docsSiteDependencies } from './docs-site-dependencies.constant.js';

const { astro, starlight, ...packageGroups } = docsSiteDependencies;

/**
 * Every package a docs site depends on, name to exact version. Beside Astro and Starlight, each other
 * group of `docsSiteDependencies` is a set of packages the site needs, so a new group is installed
 * and checked with no change here.
 */
export const docsSitePackages: Readonly<Record<string, string>> = Object.fromEntries([
  ['@astrojs/starlight', starlight],
  ['astro', astro],
  ...Object.values<Readonly<Record<string, string>>>(packageGroups).flatMap((packages) =>
    Object.entries(packages),
  ),
]);

/**
 * What Yarn 1 needs beside the direct dependency: it gives Starlight a second, newer `@astrojs/mdx` otherwise.
 * npm and pnpm do not read `resolutions`.
 */
export const docsSiteResolutions = { '@astrojs/mdx': packageGroups.mdxRendering['@astrojs/mdx'] };

/** The Node.js versions a docs site runs on: the `engines` range of the pinned Astro (`astro@7.5.2`). */
export const docsSiteNodeRange = '>=22.23.4';

/** Every other name Astro reads its config from, so a user's own config wins over the scaffold's. */
export const astroConfigEquivalents: readonly string[] = ['js', 'ts', 'mts', 'cjs', 'cts'].map(
  (extension) => `astro.config.${extension}`,
);

/** Every other place Astro reads the content collections from, the older `src/content/config.*` included. */
export const contentConfigEquivalents: readonly string[] = [
  ...['js', 'mjs', 'mts'].map((extension) => `src/content.config.${extension}`),
  ...['ts', 'js', 'mjs', 'mts'].map((extension) => `src/content/config.${extension}`),
];

/** Every other page that would be the site's home page. */
export const homePageEquivalents: readonly string[] = [
  ...['md', 'mdoc'].map((extension) => `src/content/docs/index.${extension}`),
  ...['astro', 'md', 'mdx'].map((extension) => `src/pages/index.${extension}`),
];

/**
 * The site's first icon, an open book, at the address every Starlight page links: without it each page asks for a file
 * that is not there. It follows the browser's light and dark scheme.
 */
export const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <style>
    path { fill: none; stroke: #1f2937; stroke-width: 2.5; stroke-linejoin: round; }
    @media (prefers-color-scheme: dark) { path { stroke: #e5e7eb; } }
  </style>
  <path d="M16 9c-3-2.5-7-3-12-3v18c5 0 9 .5 12 3 3-2.5 7-3 12-3V6c-5 0-9 .5-12 3zv18" />
</svg>
`;
