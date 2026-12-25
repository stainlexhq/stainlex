import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  buildLargeSdkJson,
  buildPetstoreSdkJson,
} from '../../packages/targets/docs/src/test-support/docs-sdk-json.spec-support.ts';
import type { IDocsSdkJson } from '../../packages/targets/docs/runtime/interfaces/i-docs-sdk-json.ts';
import {
  buildDocsSite,
  buildEnvironment,
  isCi,
  readTextTree,
  repositoryRoot,
  requireSeededStore,
  runFile,
  storeDirectory,
  writeDocsSite,
} from './docs-site-e2e-support.ts';

const shell = process.platform === 'win32';

/** A guide with the components most docs sites use, to prove they build offline from the seeded store. */
const componentsGuide = `---
title: Components
---

import { Aside, Card, Steps, TabItem, Tabs } from '@astrojs/starlight/components';

<Tabs>
  <TabItem label="npm">Run npm install petstore.</TabItem>
  <TabItem label="pnpm">Run pnpm add petstore.</TabItem>
</Tabs>

<Steps>

1. First step
2. Second step

</Steps>

<Aside type="tip">Tip text</Aside>

<Card title="Card title">Card body</Card>

\`\`\`ts
const answer = 42;
\`\`\`

![A pixel](../../../assets/pixel.png)
`;

/** A 1 by 1 PNG. */
const pixelPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const mdxGuide = `---
title: Setup
description: Install the SDK
---

import { Card } from '@astrojs/starlight/components';

## Install

<Card title="Heads up">Use a recent Node.</Card>

| Option | Default |
| --- | --- |
| retries | 2 |

~~old~~ text

\`\`\`bash
npm install petstore
\`\`\`
`;

/** Lays out a docs site, with a guide that uses the usual components and one that uses the usual Markdown. */
async function writeSite(siteRoot: string, sdk: IDocsSdkJson): Promise<void> {
  await writeDocsSite(siteRoot, sdk);
  mkdirSync(join(siteRoot, 'src/content/docs/guides'), { recursive: true });
  writeFileSync(join(siteRoot, 'src/content/docs/guides/setup.mdx'), mdxGuide);
  writeFileSync(join(siteRoot, 'src/content/docs/guides/components.mdx'), componentsGuide);
  mkdirSync(join(siteRoot, 'src/assets'), { recursive: true });
  writeFileSync(join(siteRoot, 'src/assets/pixel.png'), pixelPng);
}

/** Reads a file the build wrote under `dist/`. */
function readDist(siteRoot: string, path: string): string {
  return readFileSync(join(siteRoot, 'dist', path), 'utf8');
}

/** Checks the Markdown twins of the reference and the guides, and both `llms.txt` files. */
function expectTwinsAndLlms(siteRoot: string): void {
  for (const twin of ['api.md', 'api/index.md', 'api/typescript.md', 'api/typescript/index.md']) {
    expect(existsSync(join(siteRoot, 'dist', twin))).toBe(true);
  }
  const method = readDist(siteRoot, 'api/resources/pets/methods/create/index.md');
  expect(method).toContain('# pets: create (HTTP)');
  expect(method).toContain('```bash');
  expect(readDist(siteRoot, 'api/resources/pets/methods/create.md')).toBe(method);
  const guide = readDist(siteRoot, 'guides/setup.md');
  expect(readDist(siteRoot, 'guides/setup/index.md')).toBe(guide);
  expect(guide).toContain('## Install');
  expect(guide).toContain('npm install petstore');
  expect(guide).toMatch(/\| retries \| 2 +\|/u);
  expect(guide).toContain('~~old~~ text');
  expect(guide).not.toMatch(/^import |<Card|sl-anchor/mu);
  expect(existsSync(join(siteRoot, 'dist/guide.md'))).toBe(true);
  expect(readDist(siteRoot, 'guides/components/index.html')).toContain('Card body');
  const components = readDist(siteRoot, 'guides/components.md');
  for (const text of [
    'npm install petstore',
    'pnpm add petstore',
    'First step',
    'Tip text',
    'Card body',
    'const answer = 42;',
  ]) {
    expect(components).toContain(text);
  }
  expect(components).toContain('![A pixel]');
  expect(components).not.toMatch(/^import |<Tabs|<Steps/mu);
  const llms = readDist(siteRoot, 'llms.txt');
  expect(llms).toContain('# Petstore');
  expect(llms).toContain('- [Setup](/docs/guides/setup.md): Install the SDK');
  expect(llms).toContain(
    '- [create](/docs/api/resources/pets/methods/create/index.md): create summary',
  );
  const referenceOnly = readDist(siteRoot, 'api/llms.txt');
  expect(referenceOnly).toContain('## API reference');
  expect(referenceOnly).not.toContain('## Guides');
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
        // `tsc` reads no component. The checker is the repository's: a user's site does not install it.
        await runFile('pnpm', ['exec', 'astro-check', '--root', siteRoot], {
          cwd: join(repositoryRoot, 'packages/targets/docs'),
          shell,
          env: { ...buildEnvironment, ASTRO_TELEMETRY_DISABLED: '1' },
        });
        await buildDocsSite(siteRoot);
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
        expectTwinsAndLlms(siteRoot);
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
        const milliseconds = await buildDocsSite(siteRoot);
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
