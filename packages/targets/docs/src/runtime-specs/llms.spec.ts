import { describe, expect, it } from 'vitest';

import { buildLlmsTxt, llmsDetailThreshold } from '../../runtime/lib/llms.js';
import { listInjectedRoutes } from '../../runtime/lib/injected-routes.js';
import {
  buildLargeSdkJson,
  buildPetstoreSdkJson,
} from '../test-support/docs-sdk-json.spec-support.js';

const guides = [{ slug: 'getting-started', title: 'Getting started', description: 'Start here' }];

describe('buildLlmsTxt', () => {
  const base = {
    siteTitle: 'Petstore',
    sdk: buildPetstoreSdkJson(),
    basePath: '/api',
    guides,
    baseUrl: '/docs/',
  };

  it('lists the guides and the API reference, each linking its Markdown twin', () => {
    const text = buildLlmsTxt({ ...base, site: undefined, includeGuides: true });
    expect(text).toContain('# Petstore\n');
    expect(text).toContain(
      '## Guides\n\n- [Getting started](/docs/getting-started.md): Start here\n',
    );
    expect(text).toContain('## API reference\n');
    expect(text).toContain(
      '- [create](/docs/api/resources/pets/methods/create/index.md): create summary',
    );
    expect(text).toContain('- [TypeScript](/docs/api/typescript/index.md)');
    expect(text).toContain('- [Python](/docs/api/python/index.md)');
    expect(text).not.toContain('Available languages');
    expect(text).toMatch(
      /- \[Python\]\([^)]*\)\n\n#+ [^\n]+\n\n- \[Overview\]\(\/docs\/api\/index\.md\)\n- \[pets\]/u,
    );
  });

  it('marks a deprecated method, and no other', () => {
    const { pets, ...others } = base.sdk.resources;
    const create = pets?.methods.create;
    if (pets === undefined || create === undefined) {
      throw new Error('the petstore fixture has no pets.create');
    }
    const methods = { ...pets.methods, create: { ...create, deprecated: 'Use adopt.' } };
    const sdk = { ...base.sdk, resources: { pets: { ...pets, methods }, ...others } };

    const text = buildLlmsTxt({ ...base, sdk, site: undefined, includeGuides: true });

    expect(text).toContain('/methods/create/index.md) (deprecated): create summary\n');
    expect(text.match(/deprecated/gu)).toHaveLength(1);
  });

  it('writes absolute links when site is set and a Base URL line otherwise', () => {
    const absolute = buildLlmsTxt({
      ...base,
      site: 'https://pets.example.com',
      includeGuides: true,
    });
    expect(absolute).toContain('(https://pets.example.com/docs/getting-started.md)');
    expect(absolute).not.toContain('Base URL:');
    const relative = buildLlmsTxt({ ...base, site: undefined, includeGuides: true });
    expect(relative).toContain('Base URL: /docs/\n');
  });

  it('serves only the reference when the guides are left out', () => {
    const text = buildLlmsTxt({ ...base, site: undefined, includeGuides: false });
    expect(text).not.toContain('## Guides');
    expect(text).toContain('## API reference');
  });

  it('lists resources only above 2000 routes', () => {
    const large = buildLargeSdkJson(600, 4, ['typescript', 'http']);
    const text = buildLlmsTxt({ ...base, sdk: large, site: undefined, includeGuides: true });
    expect(llmsDetailThreshold).toBe(2000);
    expect(text).toContain('- [resource599](/docs/api/resources/resource599/index.md)');
    expect(text).not.toContain('methods/method0');
    expect(text).not.toContain('Start here');
  });
});

describe('listInjectedRoutes', () => {
  const patterns = (llmsTxt: boolean): string[] =>
    listInjectedRoutes('/api', llmsTxt).map((route) => route.pattern);

  it('injects the reference pages, their twins and both llms.txt files', () => {
    expect(patterns(true)).toEqual([
      '/api/[...slug]',
      '/api/[...slug].md',
      '/api/[...slug]/index.md',
      '/api.md',
      '/llms.txt',
      '/api/llms.txt',
    ]);
  });

  it('serves only the reference llms.txt when llmsTxt is false', () => {
    expect(patterns(false)).toEqual([
      '/api/[...slug]',
      '/api/[...slug].md',
      '/api/[...slug]/index.md',
      '/api.md',
      '/api/llms.txt',
    ]);
  });
});
