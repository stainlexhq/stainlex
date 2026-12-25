import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  buildLargeSdkJson,
  buildPetstoreSdkJson,
} from '../../packages/targets/docs/src/test-support/docs-sdk-json.spec-support.ts';
import type { IDocsSdkJson } from '../../packages/targets/docs/runtime/interfaces/i-docs-sdk-json.ts';
import {
  buildEnvironment,
  installSeededSite,
  isCi,
  readTextTree,
  repositoryRoot,
  requireSeededStore,
  runFile,
  storeDirectory,
} from './docs-site-e2e-support.ts';

const runtimeDirectory = join(repositoryRoot, 'packages/targets/docs/runtime');
const spikeDirectory = join(repositoryRoot, 'test/fixtures/docs/spike');
const shell = process.platform === 'win32';

const astroConfig = `import starlight from '@astrojs/starlight';
import { defineConfig, passthroughImageService } from 'astro/config';

import { stainlexDocs } from './src/stainlex/index.ts';

export default defineConfig({
  base: '/docs',
  image: { service: passthroughImageService() },
  integrations: [starlight({ title: 'Petstore', plugins: [stainlexDocs()] })],
});
`;

const tsconfig = `{ "extends": "astro/tsconfigs/strict", "include": [".astro/types.d.ts", "src/stainlex/**/*.ts"], "compilerOptions": { "noEmit": true } }\n`;

/** Lays out a site that calls `stainlexDocs()` over an SDK document, with the runtime copied into `src/stainlex/`. */
async function writeSite(siteRoot: string, sdk: IDocsSdkJson): Promise<void> {
  await installSeededSite(siteRoot);
  cpSync(join(spikeDirectory, 'src/content'), join(siteRoot, 'src/content'), { recursive: true });
  cpSync(join(spikeDirectory, 'src/content.config.ts'), join(siteRoot, 'src/content.config.ts'));
  cpSync(runtimeDirectory, join(siteRoot, 'src/stainlex'), { recursive: true });
  writeFileSync(join(siteRoot, 'src/stainlex/sdk.json'), `${JSON.stringify(sdk, null, 2)}\n`);
  writeFileSync(join(siteRoot, 'astro.config.mjs'), astroConfig);
  writeFileSync(join(siteRoot, 'tsconfig.json'), tsconfig);
}

/** Builds the site with telemetry off and returns the milliseconds it took. */
async function buildSite(siteRoot: string): Promise<number> {
  const started = Date.now();
  await runFile('pnpm', ['exec', 'astro', 'build'], {
    cwd: siteRoot,
    shell,
    env: { ...buildEnvironment, ASTRO_TELEMETRY_DISABLED: '1' },
    maxBuffer: 64 * 1024 * 1024,
  });
  return Date.now() - started;
}

const skipUnseeded = storeDirectory === undefined && !isCi;

describe('the stainlexDocs() runtime (M20 task 1548)', () => {
  it.skipIf(skipUnseeded)(
    'type-checks under the pinned Astro, and builds a page for every route under base /docs',
    async () => {
      requireSeededStore();
      const siteRoot = mkdtempSync(join(tmpdir(), 'stainlex-docs-runtime-'));
      try {
        await writeSite(siteRoot, buildPetstoreSdkJson());
        await runFile('pnpm', ['exec', 'astro', 'sync'], {
          cwd: siteRoot,
          shell,
          env: { ...buildEnvironment, ASTRO_TELEMETRY_DISABLED: '1' },
        });
        await runFile('pnpm', ['exec', 'tsc', '-p', join(siteRoot, 'tsconfig.json')], {
          cwd: repositoryRoot,
          shell,
        });
        await buildSite(siteRoot);
        const site = readTextTree(join(siteRoot, 'dist'));
        expect(site.has('api/index.html')).toBe(true);
        expect(
          site.has('api/python/resources/pets/subresources/toys/methods/retrieve/index.html'),
        ).toBe(true);
        const methodPage = site.get('api/resources/pets/methods/create/index.html') ?? '';
        expect(methodPage).toContain('href="/docs/api/resources/pets/methods/list/"');
        expect(methodPage).toMatch(
          /<summary[^>]*><span class="group-label"[^>]*><span class="large"[^>]*>API reference/u,
        );
        expect(site.get('guide/index.html')).toContain('href="/docs/api/typescript/"');
      } finally {
        rmSync(siteRoot, { recursive: true, force: true });
      }
    },
    900_000,
  );

  it.skipIf(skipUnseeded)(
    'builds a large API: four languages, hundreds of endpoints',
    async ({ annotate }) => {
      requireSeededStore();
      const siteRoot = mkdtempSync(join(tmpdir(), 'stainlex-docs-large-'));
      try {
        await writeSite(
          siteRoot,
          buildLargeSdkJson(100, 4, ['typescript', 'python', 'go', 'http']),
        );
        const milliseconds = await buildSite(siteRoot);
        const pages = [...readTextTree(join(siteRoot, 'dist')).keys()].filter(
          (path) => path.startsWith('api/') && path.endsWith('/index.html'),
        );
        await annotate(
          `large API build: ${String(pages.length)} reference pages in ${String(milliseconds)} ms`,
        );
        expect(pages.length).toBe(4 * (1 + 100 + 100 * 4));
        expect(
          existsSync(join(siteRoot, 'dist/api/go/resources/resource99/methods/method3/index.html')),
        ).toBe(true);
        const biggest = Math.max(
          ...pages.map((path) => readFileSync(join(siteRoot, 'dist', path)).length),
        );
        await annotate(`largest reference page: ${String(biggest)} bytes`);
      } finally {
        rmSync(siteRoot, { recursive: true, force: true });
      }
    },
    3_600_000,
  );
});
