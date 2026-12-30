import { fileURLToPath } from 'node:url';

import { ModelNamingService } from '@stainlex/sdk-model';
import { isSdkTargetWriter, TargetReleaseState } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { shippedTargetTypeNames } from './constants/shipped-target-type-names.constant.js';
import { buildAcmeSdkModel, buildAcmeTargetInputs } from './services/acme-model.spec-support.js';
import { createTargetModules } from './target-build.wiring.js';

/**
 * The composition root's target registry: the docs site and the OpenAPI document are shipped targets with no
 * language profile (M20 tasks 1546, 1556 and 1568).
 */
const model = await buildAcmeSdkModel();

/** The model of a fixture whose config has every target. */
const { model: everyTargetModel } = await buildAcmeTargetInputs(
  fileURLToPath(new URL('../../../test/fixtures/docs/petstore-v3', import.meta.url)),
);

describe('createTargetModules', () => {
  const { writers, shippedWriters, drivers } = createTargetModules(new ModelNamingService());

  it('ships the docs target', () => {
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
      releaseState: TargetReleaseState.shipped,
      ownedPaths: ['src/stainlex/'],
    });
    expect(docsWriter?.resolveCheckCommands(model)).toEqual([]);
    expect(docsWriter !== undefined && isSdkTargetWriter(docsWriter)).toBe(false);
    expect(shippedWriters.map(({ target }) => target)).toContain('docs');
    expect(drivers.map(({ target }) => target)).toEqual([
      'typescript',
      'python',
      'go',
      'cli',
      'mcp',
    ]);
  });

  it('ships the openapi target, owning its whole output', () => {
    const openApiWriter = writers.find(({ target }) => target === 'openapi');

    expect(openApiWriter).toMatchObject({
      releaseState: TargetReleaseState.shipped,
      ownedPaths: null,
    });
    expect(openApiWriter?.resolveCheckCommands(model)).toEqual([]);
    expect(openApiWriter !== undefined && isSdkTargetWriter(openApiWriter)).toBe(false);
    expect(shippedWriters.map(({ target }) => target)).toContain('openapi');
  });

  it('names each shipped target and its reserved type names without loading its writer', () => {
    expect([...shippedTargetTypeNames]).toEqual(
      shippedWriters.map((writer) => [
        writer.target,
        isSdkTargetWriter(writer) ? writer.reservedTypeNames : [],
      ]),
    );
  });

  it.each(drivers.map((driver) => [driver.target, driver] as const))(
    'the %s driver stays beside the SDK, and no customer gets a file of it',
    async (target, driver) => {
      const buildTarget = driver.buildTarget ?? target;
      const writer = writers.find((candidate) => candidate.target === buildTarget);
      const context = {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      };
      const listPaths = (files: ReadonlyArray<{ readonly path: string }>): string[] =>
        files.map(({ path }) => path);
      const driverPaths = listPaths(driver.files(everyTargetModel));
      const sdkPaths = listPaths((await writer?.write(everyTargetModel, context)) ?? []);

      expect(driverPaths).not.toEqual([]);
      expect(driverPaths.filter((path) => path.startsWith(`${driver.sdkDirectoryName}/`))).toEqual(
        [],
      );
      expect(sdkPaths).not.toEqual([]);
      expect(sdkPaths.filter((path) => path.startsWith('conformance/'))).toEqual([]);
    },
  );

  it.each(writers.filter(isSdkTargetWriter).map((writer) => [writer.target, writer] as const))(
    'the %s target answers what init asks every shipped target about a name',
    (_target, { languageProfile }) => {
      expect(languageProfile.isClientNameWritable('Bookshop')).toBe(true);
      expect(languageProfile.isClientOptionNameFree('api_key', ['api_key'])).toBe(true);
    },
  );
});
