import { ModelNamingService } from '@stainlex/sdk-model';
import { isSdkTargetWriter, TargetReleaseState } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { buildAcmeSdkModel } from './services/acme-model.spec-support.js';
import { createTargetModules } from './target-build.wiring.js';

/**
 * The composition root's target registry: the docs site joins it as a preview target with no
 * language profile (M20 task 1546).
 */
const model = await buildAcmeSdkModel();

describe('createTargetModules', () => {
  const { writers, shippedWriters, drivers } = createTargetModules(new ModelNamingService());

  it('registers the docs target as preview', () => {
    const docsWriter = writers.find(({ target }) => target === 'docs');

    expect(writers.map(({ target }) => target)).toEqual([
      'typescript',
      'python',
      'go',
      'cli',
      'docs',
      'openapi',
    ]);
    expect(docsWriter).toMatchObject({
      releaseState: TargetReleaseState.preview,
      ownedPaths: ['src/stainlex/'],
    });
    expect(docsWriter?.resolveCheckCommands(model)).toEqual([]);
    expect(docsWriter !== undefined && isSdkTargetWriter(docsWriter)).toBe(false);
    expect(shippedWriters.map(({ target }) => target)).not.toContain('docs');
    expect(drivers.map(({ target }) => target)).toEqual([
      'typescript',
      'python',
      'go',
      'cli',
      'mcp',
    ]);
  });

  it('registers the openapi target as preview, owning its whole output', () => {
    const openApiWriter = writers.find(({ target }) => target === 'openapi');

    expect(openApiWriter).toMatchObject({
      releaseState: TargetReleaseState.preview,
      ownedPaths: null,
    });
    expect(openApiWriter?.resolveCheckCommands(model)).toEqual([]);
    expect(openApiWriter !== undefined && isSdkTargetWriter(openApiWriter)).toBe(false);
    expect(shippedWriters.map(({ target }) => target)).not.toContain('openapi');
  });

  it.each(writers.filter(isSdkTargetWriter).map((writer) => [writer.target, writer] as const))(
    'the %s target answers what init asks every shipped target about a name',
    (_target, { languageProfile }) => {
      expect(languageProfile.isClientNameWritable('Bookshop')).toBe(true);
      expect(languageProfile.isClientOptionNameFree('api_key', ['api_key'])).toBe(true);
    },
  );
});
