import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildModel, typeScriptWriter } from '../test-support/sdk-pipeline.spec-support.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

/** The control characters, a byte order mark and the two Unicode line ends, with a comment's end. */
const hostileText = 'Hostile \u0000\u0001\b\v\f\u001b\u007f\uFEFF\u2028\u2029 */ text\r\nend.';

/** The spec as JSON, which YAML reads as is: the text as every kind of description, and as an enum value. */
const hostileSpec = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'Pets', version: '1.0.0' },
  paths: {
    '/pets': {
      post: {
        operationId: 'createPet',
        description: hostileText,
        deprecated: true,
        'x-stainless-deprecation-message': hostileText,
        parameters: [
          { name: 'page', in: 'query', description: hostileText, schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: hostileText,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Pet: {
        type: 'object',
        description: hostileText,
        properties: {
          name: { type: 'string', description: hostileText },
          kind: { type: 'string', enum: [hostileText, 'dog'] },
        },
      },
    },
  },
});

/** The config. */
const config = `organization: { name: acme }
environments: { production: https://pets.invalid }
resources:
  pets:
    models: { pet: Pet }
    methods: { create: post /pets }
targets:
  typescript: { package_name: pets }
`;

describe("control characters in a spec's text (R-B)", () => {
  let directory: string;

  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), 'stainlex-ts-control-'));
  });

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('the SDK type-checks', async () => {
    const files = await typeScriptWriter.write(await buildModel(directory, hostileSpec, config), {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });

    expect(compileStrictly(files, directory, 'pets')).toEqual({ status: 0, output: '' });
  });
});
