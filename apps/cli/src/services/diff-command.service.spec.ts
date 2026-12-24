import type { IDiffOutcome, IDiffRequest, IStainlexCore } from '@stainlex/core';
import { describe, expect, it } from 'vitest';

import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** A diff that found nothing. */
const emptyOutcome: IDiffOutcome = {
  base: 'abc1234',
  head: null,
  targets: [],
  modelDiff: { addedMethods: [], removedMethods: [], changedMethods: [], changedDefaults: [] },
  baselines: [],
  diagnostics: [],
  acknowledged: [],
  isFailing: false,
  baseBuildDiagnostics: [],
  headBuildDiagnostics: [],
};

/**
 * Runs `stainlex diff` over a fake pipeline and returns the request it was given.
 *
 * @param args - the arguments after `stainlex diff`.
 * @returns the diff request.
 */
async function runDiff(args: readonly string[]): Promise<IDiffRequest | undefined> {
  let request: IDiffRequest | undefined;
  const stainlexCore: IStainlexCore = {
    version: '9.9.9',
    configSchema: {},
    build: () => Promise.reject(new Error('Not expected.')),
    lint: () => Promise.reject(new Error('Not expected.')),
    transformSpec: () => Promise.reject(new Error('Not expected.')),
    stop: () => Promise.resolve(),
    kill: () => undefined,
    ...uncalledWorkspaceWatchAndConformanceMethods,
    diff: (diffRequest) => {
      request = diffRequest;
      return Promise.resolve(emptyOutcome);
    },
  };
  await new CliProgramService(
    () => stainlexCore,
    new CapturingReporter(),
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', 'stainlex', 'diff', ...args], '/work');
  return request;
}

describe('stainlex diff --offline (M18 task 1356)', () => {
  it('passes --offline to the pipeline, and online without it', async () => {
    const offline = await runDiff(['main', '--breaking', '--offline']);
    const online = await runDiff(['main', '--breaking']);

    expect(offline?.isOffline).toBe(true);
    expect(online?.isOffline).toBe(false);
  });
});
