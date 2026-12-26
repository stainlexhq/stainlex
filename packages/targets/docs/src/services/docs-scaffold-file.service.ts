import type { IOutputFile } from '@stainlex/writer-kit';

import {
  astroConfigEquivalents,
  contentConfigEquivalents,
  docsSiteNodeRange,
  docsSitePackages,
  docsSiteResolutions,
  faviconSvg,
  homePageEquivalents,
} from '../constants/docs-scaffold.constant.js';
import { docsOwnedPath } from '../constants/docs-target.constant.js';
import type { DocsDependencyService } from './docs-dependency.service.js';

/**
 * Writes the scaffold of a docs site: the Astro project around `src/stainlex/`, which is the user's from
 * the first build on (F45, M20 D222).
 *
 * @remarks
 * - Each file is written only while neither it nor an equivalent exists, and never again.
 * - Nothing here needs the network after the install: images pass through unprocessed, so the `sharp`
 *   that Astro installs is not used, and Astro's telemetry is turned off in the config itself, which `dev`, `build` and
 *   `preview` all load before they would send anything.
 */
export class DocsScaffoldFileService {
  /**
   * @param docsDependencyService - checks the `package.json` the user made their own.
   */
  constructor(private readonly docsDependencyService: DocsDependencyService) {}

  /**
   * Lists the scaffold files.
   *
   * @param organizationName - the organisation's name as the config writes it, which titles the site.
   * @returns the files in path order, each with its scaffold rule.
   */
  listFiles(organizationName: string): readonly IOutputFile[] {
    return [
      this.toScaffold('.gitattributes', this.buildGitAttributes()),
      this.toScaffold('.gitignore', 'node_modules/\ndist/\n.astro/\n'),
      this.toScaffold('.prettierignore', this.buildFormatterIgnore()),
      this.toScaffold(
        'astro.config.mjs',
        this.buildAstroConfig(organizationName),
        astroConfigEquivalents,
      ),
      {
        path: 'package.json',
        content: this.buildPackageManifest(organizationName),
        scaffold: {
          presentWhenAnyOf: [],
          inspectKept: (text) => this.docsDependencyService.findOutdated(text),
        },
      },
      this.toScaffold('public/favicon.svg', faviconSvg),
      this.toScaffold('src/content.config.ts', this.buildContentConfig(), contentConfigEquivalents),
      this.toScaffold(
        'src/content/docs/index.mdx',
        this.buildHomePage(organizationName),
        homePageEquivalents,
      ),
      this.toScaffold('tsconfig.json', this.buildTsConfig()),
    ];
  }

  private toScaffold(
    path: string,
    content: string,
    presentWhenAnyOf: readonly string[] = [],
  ): IOutputFile {
    return { path, content, scaffold: { presentWhenAnyOf } };
  }

  /** Marks the generated folder, so a forge folds it in a review. */
  private buildGitAttributes(): string {
    return `${docsOwnedPath}** linguist-generated=true\n`;
  }

  /** Keeps Prettier out of the generated folder: a build refuses files that were changed. */
  private buildFormatterIgnore(): string {
    return [
      '# stainlex build refuses to replace a file of this folder that was changed.',
      docsOwnedPath,
      '',
      'dist/',
      '.astro/',
      '',
    ].join('\n');
  }

  private buildAstroConfig(organizationName: string): string {
    // `JSON.stringify` gives a valid JavaScript string for any name.
    return `import starlight from '@astrojs/starlight';
import { defineConfig, passthroughImageService } from 'astro/config';

import { stainlexDocs } from './src/stainlex/index.ts';

// Astro sends usage data unless this is set. Delete the line to allow it.
process.env.ASTRO_TELEMETRY_DISABLED ??= '1';

// This file is yours: stainlex wrote it once and never changes it.
export default defineConfig({
  // The address the site is served from, and its path when that is not the root:
  // site: 'https://docs.example.com',
  // base: '/docs',

  // Serves images as they are, so the site needs no image library.
  image: { service: passthroughImageService() },
  integrations: [
    starlight({
      title: ${JSON.stringify(organizationName)},
      // The API reference, at /api. Options: basePath (default '/api') and llmsTxt (default true).
      plugins: [stainlexDocs()],
      // With no sidebar, every guide and the API reference are listed. To choose the order, list your
      // own entries; the last one here stands for the API reference:
      // sidebar: ['index', { label: 'stainlex:api', link: '/' }],
    }),
  ],
});
`;
  }

  /** Builds the package manifest, with the pinned versions. */
  private buildPackageManifest(organizationName: string): string {
    const manifest = {
      name: this.toPackageName(organizationName),
      // Yarn 1 leaves a folder of a workspace out when it has no version.
      version: '0.0.0',
      private: true,
      type: 'module',
      scripts: { dev: 'astro dev', build: 'astro build', preview: 'astro preview' },
      engines: { node: docsSiteNodeRange },
      dependencies: docsSitePackages,
      resolutions: docsSiteResolutions,
    };
    return `${JSON.stringify(manifest, null, 2)}\n`;
  }

  /** Derives a valid npm package name; `docs` for a name with no ASCII letter or digit. */
  private toPackageName(organizationName: string): string {
    const words = organizationName.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    return [...words, 'docs'].join('-');
  }

  private buildContentConfig(): string {
    return `import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { defineCollection } from 'astro:content';

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
};
`;
  }

  /** Builds the home page. The name goes only into the frontmatter, as MDX would read braces in it. */
  private buildHomePage(organizationName: string): string {
    return `---
title: ${JSON.stringify(organizationName)}
description: Guides and the API reference.
---

export const apiReference = \`\${import.meta.env.BASE_URL.replace(/\\/$/, '')}/api/\`;

The <a href={apiReference}>API reference</a> documents every endpoint.

This page is \`src/content/docs/index.mdx\`. Change it, and add a guide by creating a Markdown file beside it.
`;
  }

  private buildTsConfig(): string {
    const config = {
      extends: 'astro/tsconfigs/strict',
      include: ['.astro/types.d.ts', '**/*'],
      exclude: ['dist'],
    };
    return `${JSON.stringify(config, null, 2)}\n`;
  }
}
