import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';
import { createAcmeBuildRequest } from './acme-model.spec-support.js';

/** Writing, checking and testing one SDK, with room for two 30 s starts of Prism. */
const buildTimeoutMs = 300_000;

/** A config whose one method is bound to `get /books`, so `get /authors` is not used. */
const booksConfig = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'resources:',
  '  books:',
  '    methods:',
  '      list: get /books',
  'targets:',
  '  typescript: { package_name: acme }',
  '',
].join('\n');

/**
 * Renders an operation with one JSON response.
 *
 * @param schemaName - the component its response's schema refers to.
 * @returns the operation, in flow style.
 */
const renderOperation = (schemaName: string): string =>
  `{ responses: { '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/${schemaName}' } } } } } }`;

/**
 * Renders a spec with a used `get /books` and an unused `get /authors`.
 *
 * @param bookSchemaName - the component the used response refers to.
 * @param authorSchemaName - the component the unused response refers to.
 * @returns the spec's text.
 */
const renderSpec = (bookSchemaName: string, authorSchemaName: string): string =>
  [
    'openapi: 3.0.3',
    'info: { title: Library, version: 1.0.0 }',
    'paths:',
    '  /books:',
    `    get: ${renderOperation(bookSchemaName)}`,
    '  /authors:',
    `    get: ${renderOperation(authorSchemaName)}`,
    'components:',
    '  schemas:',
    '    Book: { type: object, properties: { id: { type: string } } }',
    '',
  ].join('\n');

/** The tests of a built SDK on real Prism, which refuses a spec with any broken `$ref`. */
describe('the mock server of a spec with a broken $ref (F1, F35, D240)', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'stainlex-broken-reference-mock-'));
    mkdirSync(join(directory, '.stainlex'));
    writeFileSync(
      join(directory, '.stainlex', 'workspace.json'),
      JSON.stringify({
        openapi_spec: '../openapi.yml',
        stainlex_config: '../stainlex.yml',
        targets: { typescript: { output_path: '../sdk' } },
      }),
    );
    writeFileSync(join(directory, 'stainlex.yml'), booksConfig);
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  /**
   * Builds the SDK of a spec and runs its tests.
   *
   * @param spec - the spec's text.
   * @returns the build's outcome.
   */
  async function build(spec: string): Promise<IBuildOutcome> {
    writeFileSync(join(directory, 'openapi.yml'), spec);
    const core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });
    return core.build({ ...createAcmeBuildRequest(directory), isTestStepSkipped: false });
  }

  it(
    'builds and tests the SDK when nothing uses the $ref, and leaves it out of the mock spec',
    { timeout: buildTimeoutMs },
    async () => {
      const outcome = await build(renderSpec('Book', 'Missing'));

      expect(outcome.error).toBeNull();
      expect(outcome.failedTargets).toEqual([]);
      expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(['typescript']);
      expect(
        outcome.diagnostics
          .filter(({ code }) => code === 'OAS/ReferenceNotFound')
          .map(({ severity }) => severity),
      ).toEqual([DiagnosticSeverity.warning]);
      const mockSpec = readFileSync(join(directory, 'sdk/scripts/mock-spec.json'), 'utf8');
      expect(mockSpec).not.toContain('Missing');
      expect(mockSpec).toContain('"$ref": "#/components/schemas/Book"');
    },
  );

  it(
    "fails with Prism's own message when a method uses the $ref",
    { timeout: buildTimeoutMs },
    async () => {
      const outcome = await build(renderSpec('Missing', 'Missing'));

      expect(outcome.isFailing).toBe(true);
      expect(outcome.writtenTargets).toEqual([]);
      expect(outcome.error?.message).toContain('Prism exited during start-up');
      expect(outcome.error?.message).toContain('"#/components/schemas/Missing" does not exist');
    },
  );
});
