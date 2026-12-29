import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

describe('a config guessed for every shipped target (task 738)', () => {
  let core: IStainlexCore;
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-init-build-'));
  useSeededCheckEnvironment();

  beforeAll(() => {
    core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });
  });

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('builds with no Error', async () => {
    writeFileSync(join(directory, 'openapi.yml'), spec);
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
  }, 600_000);
});
