import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { IDocsSdkJson } from '../../runtime/interfaces/i-docs-sdk-json.js';
import { buildLlmsTxt } from '../../runtime/lib/llms.js';
import { printReferencePage } from '../../runtime/lib/markdown.js';
import { buildReferenceRoutes } from '../../runtime/lib/routes.js';
import { buildTwinScope } from '../test-support/docs-sdk-json.spec-support.js';

/** The petstore docs fixture, whose `sdk.json` golden is what a build writes (`docs-golden.spec.ts`). */
const fixturePath = fileURLToPath(
  new URL('../../../../../test/fixtures/docs/petstore-v3/', import.meta.url),
);
const sdk = JSON.parse(
  readFileSync(join(fixturePath, 'golden/src/stainlex/sdk.json'), 'utf8'),
) as IDocsSdkJson;

/**
 * The Markdown twins of petstore, one golden per language, and its `llms.txt`: a change in how a page is printed shows
 * here, where the goldens of the site hold the runtime only by the hash of its source.
 *
 * To rewrite the goldens after a change that is meant, run this file with `-u` and read the diff.
 */
describe('the printed Markdown twins of petstore', () => {
  const routes = buildReferenceRoutes(sdk, '/api');

  it.each(sdk.docs.languages)('match the golden: %s', async (language) => {
    const pages = routes
      .filter((route) => route.language === language)
      .map(
        (route) =>
          `<!-- ${route.path} -->\n${printReferencePage(route, buildTwinScope(sdk, language))}`,
      );

    await expect(pages.join('\n')).toMatchFileSnapshot(
      join(fixturePath, 'twins', `${language}.md`),
    );
  });

  it('match the golden: llms.txt', async () => {
    const text = buildLlmsTxt({
      siteTitle: 'Petstore',
      sdk,
      basePath: '/api',
      guides: [],
      includeGuides: false,
      baseUrl: '/docs/',
      site: undefined,
    });

    await expect(text).toMatchFileSnapshot(join(fixturePath, 'twins/llms.txt'));
  });
});
