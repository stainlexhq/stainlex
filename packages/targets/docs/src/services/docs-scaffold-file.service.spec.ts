import type { IOutputFile } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { docsSiteDependencies } from '../constants/docs-site-dependencies.constant.js';
import type { IPackageDependencies } from '../interfaces/i-package-dependencies.js';
import { DocsDependencyService } from './docs-dependency.service.js';
import { DocsScaffoldFileService } from './docs-scaffold-file.service.js';

/** The files a docs site starts from, which are the user's after the first build (M20 task 1552). */
describe('DocsScaffoldFileService', () => {
  const service = new DocsScaffoldFileService(new DocsDependencyService());

  /** Finds one scaffold file of a site. */
  function fileOf(path: string, organizationName = 'Acme'): IOutputFile {
    const file = service.listFiles(organizationName).find((candidate) => candidate.path === path);
    if (file === undefined) {
      throw new Error(`no scaffold file ${path}`);
    }
    return file;
  }

  it('lists every scaffold file, each with its rule', () => {
    expect(
      service.listFiles('Acme').map(({ path, scaffold }) => [path, scaffold?.presentWhenAnyOf]),
    ).toEqual([
      ['.gitattributes', []],
      ['.gitignore', []],
      ['.prettierignore', []],
      [
        'astro.config.mjs',
        ['js', 'ts', 'mts', 'cjs', 'cts'].map((extension) => `astro.config.${extension}`),
      ],
      ['package.json', []],
      ['public/favicon.svg', []],
      [
        'src/content.config.ts',
        [
          'src/content.config.js',
          'src/content.config.mjs',
          'src/content.config.mts',
          'src/content/config.ts',
          'src/content/config.js',
          'src/content/config.mjs',
          'src/content/config.mts',
        ],
      ],
      [
        'src/content/docs/index.mdx',
        [
          'src/content/docs/index.md',
          'src/content/docs/index.mdoc',
          'src/pages/index.astro',
          'src/pages/index.md',
          'src/pages/index.mdx',
        ],
      ],
      ['tsconfig.json', []],
    ]);
  });

  it('writes no @stainless package into package.json', () => {
    expect(fileOf('package.json').content).not.toContain('@stainless');
  });

  it('pins the versions of the docs site constant, and uses no sharp', () => {
    const manifest: unknown = JSON.parse(fileOf('package.json').content);

    expect(manifest).toMatchObject({
      name: 'acme-docs',
      version: '0.0.0',
      private: true,
      type: 'module',
      scripts: { dev: 'astro dev', build: 'astro build', preview: 'astro preview' },
      engines: { node: '>=22.23.4' },
      dependencies: {
        '@astrojs/starlight': docsSiteDependencies.starlight,
        astro: docsSiteDependencies.astro,
      },
      resolutions: { '@astrojs/mdx': docsSiteDependencies.mdxRendering['@astrojs/mdx'] },
    });
    // npm refuses an override of a direct dependency that later differs, and pnpm does not read it here.
    expect(manifest).not.toHaveProperty('overrides');
    expect(fileOf('astro.config.mjs').content).toContain(
      'image: { service: passthroughImageService() }',
    );
  });

  it('installs the packages of every group of the docs site constant, whatever the groups are', () => {
    const { dependencies } = JSON.parse(fileOf('package.json').content) as IPackageDependencies;
    const groups = Object.values<string | Readonly<Record<string, string>>>({
      ...docsSiteDependencies,
    }).filter((group) => typeof group === 'object');

    expect(dependencies).toMatchObject(Object.assign({}, ...groups));
    expect(Object.keys(dependencies ?? {})).toHaveLength(
      2 + groups.flatMap((group) => Object.keys(group)).length,
    );
  });

  it('shows where the API reference goes in a sidebar the user writes', () => {
    expect(fileOf('astro.config.mjs').content).toContain("{ label: 'stainlex:api', link: '/' }");
  });

  it('calls stainlexDocs() and turns Astro telemetry off for every command', () => {
    const { content } = fileOf('astro.config.mjs');

    expect(content).toContain("import { stainlexDocs } from './src/stainlex/index.ts';");
    expect(content).toContain('plugins: [stainlexDocs()]');
    expect(content).toContain("process.env.ASTRO_TELEMETRY_DISABLED ??= '1';");
  });

  it("keeps the formatter and the reviewer's diff out of src/stainlex/", () => {
    expect(fileOf('.prettierignore').content.split('\n')).toContain('src/stainlex/');
    expect(fileOf('.gitattributes').content).toContain('src/stainlex/** linguist-generated=true');
  });

  it.each([
    [`O'Hara \\ "Quotes" \${x} {y} </script>`, 'o-hara-quotes-x-y-script-docs'],
    ['株式会社', 'docs'],
    ['  ACME, Inc. ', 'acme-inc-docs'],
  ])('writes valid files for an organisation named %s', (organizationName, packageName) => {
    const manifest: unknown = JSON.parse(fileOf('package.json', organizationName).content);
    const title = JSON.stringify(organizationName);

    expect(manifest).toMatchObject({ name: packageName });
    expect(fileOf('astro.config.mjs', organizationName).content).toContain(`title: ${title},`);
    const [, frontmatter = '', body] = fileOf(
      'src/content/docs/index.mdx',
      organizationName,
    ).content.split('---\n');
    expect(frontmatter).toContain(`title: ${title}\n`);
    expect(body).not.toContain(organizationName);
  });
});
