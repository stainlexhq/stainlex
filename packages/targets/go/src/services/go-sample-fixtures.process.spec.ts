import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ModelNamingService } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listWrittenResources } from '../constants/go-written-scope.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';
import {
  buildShapeModel,
  checkShapeSdk,
  createShapeWriter,
  writeShapeSdk,
} from '../test-support/go-shape-sdk.spec-support.js';

/** Reads a file of a real spec's fixture. */
const readFixture = (path: string): string =>
  readFileSync(
    fileURLToPath(new URL(`../../../../../test/fixtures/openapi/${path}`, import.meta.url)),
    'utf8',
  );

/**
 * Petstore's models that its shared `Pet` holds, which Go refuses outside `$shared` (`Model/SharedUsesUnshared`).
 */
const petModels = /^ {6}(?:category|tag): .*\n/gmu;

/** Moves Petstore's `category` and `tag` into `$shared`, so Go writes its SDK. */
const sharePetModels = (config: string): string =>
  config
    .replace(petModels, '')
    .replace(/^( {6}pet: .*\n)/mu, (line) => `${line}${(config.match(petModels) ?? []).join('')}`);

/** Gives a fixture's config one Go target, on a surface. */
const withGoTarget = (config: string, surface: GoSurface): string => {
  const options = `{ go_module_path_override: example.invalid/sample-go, enable_v2: ${String(surface === GoSurface.v2)} }`;
  return config.replace(
    /^targets:\n(?:[ #].*\n|\n)*/mu,
    `targets:\n  go: { package_name: sample, options: ${options} }\n`,
  );
};

describe.each([
  ['petstore-v3', 'petstore-v3/openapi.json', [GoSurface.v1, GoSurface.v2]],
  ['spotify', 'spotify/openapi.yml', [GoSurface.v1, GoSurface.v2]],
  // Honcho's nullable bodies have no v1 form, so Go refuses its SDK there.
  ['honcho', 'honcho/openapi.json', [GoSurface.v2]],
])('the Go samples of %s (R-M)', (fixture, specPath, surfaces) => {
  it.each(surfaces)(
    'has a sample for every method on %s, each vetted against the SDK',
    { timeout: goColdBuildTimeoutMs },
    async (surface) => {
      const model = await buildShapeModel(
        readFixture(specPath),
        withGoTarget(sharePetModels(readFixture(`${fixture}/stainless.yml`)), surface),
      );
      const { codeSnippetService } = createGoModule(new ModelNamingService());
      const samples = listWrittenResources(model.resources).flatMap(({ methods, resourcePath }) =>
        methods.map((method) => ({
          name: [...resourcePath, method.name].join('.'),
          sample: codeSnippetService.renderMethodSnippets(model, {
            resourcePath: [...resourcePath],
            method,
          }),
        })),
      );
      const files = await writeShapeSdk(createShapeWriter(), model);
      const programs = samples.flatMap(({ name, sample }) =>
        typeof sample?.defaultSnippet === 'string'
          ? [{ path: `samples/${name}/main.go`, content: `${sample.defaultSnippet}\n` }]
          : [],
      );

      expect(samples.length).toBeGreaterThan(0);
      expect(
        samples.flatMap(({ name, sample }) =>
          (sample?.warnings ?? []).map(({ cause }) => `${name}: ${cause ?? ''}`),
        ),
      ).toEqual([]);
      expect(files.length).toBeGreaterThan(0);
      const unformatted = await checkShapeSdk(
        [...files, ...programs],
        'samples_test.go',
        'package sample_test\n',
      );
      expect(unformatted.filter((path) => path.startsWith('samples'))).toEqual([]);
    },
  );
});
