import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FailOnThreshold } from '@stainlex/diagnostics';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { useSeededCheckEnvironment } from '../../../../test/support/seeded-check-environment.mjs';
import { createStainlexCore } from '../core.module.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IStainlexCore } from '../interfaces/i-stainlex-core.js';

/** A spec with one operation and no server, so every key a target needs is guessed. */
const spec = [
  'openapi: 3.0.3',
  'info: { title: Acme Payments, version: 1.0.0 }',
  'paths:',
  '  /accounts:',
  '    get:',
  '      responses:',
  "        '200':",
  '          description: ok',
  "          content: { application/json: { schema: { $ref: '#/components/schemas/Account' } } }",
  'components:',
  '  schemas:',
  '    Account: { type: object, properties: { id: { type: string } } }',
  '',
].join('\n');

/**
 * The status page's API in small (F50): every path begins with a page, a list is a bare array, a body is
 * one named object, sent as JSON or as a form, a change takes an `Idempotency-Key`, and an `Error`
 * component is what every call answers when it says no.
 */
const pagedByPathSpec = readFileSync(
  new URL('../../../../test/fixtures/openapi/scoped-incidents.yaml', import.meta.url),
  'utf8',
);

describe('a config guessed for every shipped target (task 738)', () => {
  let core: IStainlexCore;
  const root = mkdtempSync(join(tmpdir(), 'stainlex-init-build-'));
  useSeededCheckEnvironment();

  beforeAll(() => {
    core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ['one operation and no server', spec],
    ['the shapes of the status page API', pagedByPathSpec],
  ])(
    'builds %s with no Error',
    async (_name, text) => {
      const directory = mkdtempSync(join(root, 'project-'));
      writeFileSync(join(directory, 'openapi.yml'), text);
      const request: IBuildRequest = {
        startDirectory: directory,
        configOverride: null,
        specOverrides: [],
        isVerbose: false,
        allowRemoteRefs: false,
        failOn: FailOnThreshold.error,
        isTestStepSkipped: true,
        isIntegrating: false,
        isPushing: false,
        isResuming: false,
      };
      const targets = ['typescript', 'python', 'go', 'cli'];
      await core.init({
        ...request,
        targets,
        org: null,
        from: null,
        apiName: null,
        isDirtyAllowed: false,
      });

      const outcome = await core.build(request);

      expect(outcome.failedTargets).toEqual([]);
      expect(outcome.isFailing).toBe(false);
      expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(targets);
    },
    600_000,
  );
});
