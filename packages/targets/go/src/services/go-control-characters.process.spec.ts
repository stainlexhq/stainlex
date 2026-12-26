import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { GoSurface } from '../enums/go-surface.enum.js';
import {
  buildShapeModel,
  checkShapeSdk,
  createShapeWriter,
  toShapeGoTarget,
  writeShapeSdk,
} from '../test-support/go-shape-sdk.spec-support.js';

/** A NUL and a byte order mark, which Go refuses anywhere in a source file, comments included. */
const refusedCharacters = '\u0000\uFEFF';

/** A description holding both, a carriage return, which gofmt drops, and other control characters. */
const hostileText = `Hostile${refusedCharacters}text\r\nnext\rline \u0001\b\v\f\u001b\u007f end.`;

/** The answer of every method. */
const petResponses = {
  '200': {
    description: hostileText,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
  },
};

/** The spec as JSON, which YAML reads as is: the text wherever a spec's text becomes Go source. */
const hostileSpec = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'Petstore', description: hostileText, version: '1.0.0' },
  servers: [{ url: 'https://petstore.invalid', description: hostileText }],
  paths: {
    '/pets/{pet_id}': {
      post: {
        operationId: 'updatePet',
        summary: hostileText,
        description: hostileText,
        deprecated: true,
        'x-stainless-deprecation-message': hostileText,
        parameters: [
          {
            name: 'pet_id',
            in: 'path',
            required: true,
            description: hostileText,
            example: `id${refusedCharacters}`,
            schema: { type: 'string' },
          },
          { name: 'page', in: 'query', description: hostileText, schema: { type: 'string' } },
          { name: 'X-Trace', in: 'header', description: hostileText, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: hostileText, example: hostileText },
                  kind: { type: 'string', description: hostileText, enum: ['cat', 'dog'] },
                },
              },
            },
          },
        },
        responses: petResponses,
      },
    },
  },
  components: {
    schemas: {
      Pet: {
        type: 'object',
        description: hostileText,
        properties: {
          [`na${refusedCharacters}me`]: { type: 'string', description: hostileText },
          kind: { type: 'string', description: hostileText, enum: ['cat', 'dog'] },
          tag: {
            type: 'object',
            description: hostileText,
            properties: { label: { type: 'string', description: hostileText, deprecated: true } },
          },
        },
      },
    },
  },
});

/**
 * The config, on one surface.
 *
 * @param surface - the surface written.
 * @returns the `stainless.yml`.
 */
function toConfig(surface: GoSurface): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    'resources:\n  pets:\n    models: { pet: Pet }\n    methods:\n',
    '      update: post /pets/{pet_id}\n',
    toShapeGoTarget(surface),
  ].join('');
}

describe.each([GoSurface.v1, GoSurface.v2])(
  "control characters in a spec's text on %s (R-B)",
  (surface) => {
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      const model = await buildShapeModel(hostileSpec, toConfig(surface));
      files = await writeShapeSdk(createShapeWriter(), model);
    });

    it('writes no character Go refuses, and each comment line break as a line of its own', () => {
      const goFiles = files.filter(({ path }) => path.endsWith('.go'));
      const source = goFiles.find(({ path }) => path === 'pet.go')?.content ?? '';

      expect(
        goFiles.filter(({ content }) => /[\0\uFEFF\r]/u.test(content)).map(({ path }) => path),
      ).toEqual([]);
      expect(source).toContain('// Hostile\uFFFD\uFFFDtext\n// next\n// line ');
    });

    it('the SDK is gofmt-clean, vets and runs', { timeout: goColdBuildTimeoutMs }, async () => {
      await expect(
        checkShapeSdk(files, 'extra_test.go', 'package petstore_test\n'),
      ).resolves.toEqual([]);
    });
  },
);
