import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { createDiagnosticsModule } from '@stainlex/diagnostics';
import { createMigrateModule, type IAdoptionRecord, type IMigrateModule } from '@stainlex/migrate';
import { createMockServerModule } from '@stainlex/mock-server';
import { GitBranchService, GitRepositoryService } from '@stainlex/repo';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { NodeFileSystem } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { buildStainlessRepository } from '../../../../test/support/stainless-repo-builder.mjs';
import type { IAdoptOutcome } from '../interfaces/i-adopt-outcome.js';
import type { IAdoptRequest } from '../interfaces/i-adopt-request.js';
import { AdoptionService } from './adoption.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { ToolchainService } from './toolchain.service.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-adoption-service-'));
const runner = new ChildProcessService(new EnvService(), 0);
const toolchain = new ToolchainService(new EnvService());

/** The migrate module as the composition root wires it, over real git. */
const migrateModule: IMigrateModule = createMigrateModule(
  createConfigModule(createSourcePositionsModule().yamlSourceService),
  {
    fileSystem: new NodeFileSystem(),
    gitRepositoryService: new GitRepositoryService(runner, 'git'),
    gitBranchService: new GitBranchService(runner, 'git'),
  },
  { now: () => new Date(0) },
  {
    processRunner: runner,
    toolchain,
    mockServer: createMockServerModule(runner).mockServer,
    limits: { timeoutMs: 1_000, outputLimitChars: 1_000 },
    inheritedPythonPath: null,
    checkEnvironments: {
      lease: () => Promise.reject(new Error('no check environment in this spec')),
    },
  },
);

/** A record a later step could have written before it threw. */
const record: IAdoptionRecord = {
  target: 'typescript',
  integratedBranch: 'next',
  forgeRepository: null,
  integration: {
    baseGenerated: 'a'.repeat(40),
    adoptedGenerated: 'b'.repeat(40),
    baseIntegrated: 'c'.repeat(40),
    adoptedIntegrated: 'd'.repeat(40),
    conflict: null,
    resolvedPaths: [],
  },
};

/**
 * Builds the service on the real migrate module, with steps 4 to 9 replaced by one that throws,
 * after recording the adoption when asked: the castiron layout stops at step 0, which hands the run
 * to `concludeRefused`.
 *
 * @param isRecording - whether the throwing step records the adoption first.
 * @returns the service.
 */
function createService(isRecording: boolean): AdoptionService {
  const failStep = (): Promise<never> => Promise.reject(new Error('a later step failed'));
  return new AdoptionService({
    adoptionInputService: { measureCandidate: failStep, measureConfigCommit: failStep },
    buildService: { buildWithModel: () => Promise.reject(new Error('no build in this spec')) },
    migrateModule,
    diagnosticsModule: createDiagnosticsModule(),
    adoptionStepsService: {
      runSteps: failStep,
      suppress: (raised) => raised,
      concludeRefused: async (workspace): Promise<IAdoptOutcome> => {
        if (isRecording) {
          await migrateModule.adoptionWorkspaceService.recordAdoption(workspace, record);
        }
        return failStep();
      },
    },
  });
}

/**
 * Builds a castiron repository and the request that adopts it from its own start directory.
 *
 * @param name - the repository's directory name.
 * @returns the request.
 */
function prepareRequest(name: string): IAdoptRequest {
  const { workingPath } = buildStainlessRepository(scratchDirectory, name, { layout: 'castiron' });
  const startDirectory = join(scratchDirectory, `${name}-start`);
  mkdirSync(startDirectory);
  return {
    repositoryPath: workingPath,
    startDirectory,
    frozenAt: new Date(Date.now() + 3_600_000),
    candidateSources: null,
    configRepositoryPath: null,
    transformedSpecPath: null,
    botIdentity: null,
    isPushing: false,
  };
}

afterAll(() => {
  rmSync(scratchDirectory, { recursive: true, force: true });
});

describe('AdoptionService', () => {
  it('keeps the scratch clone and its record when a step throws after the adoption is recorded', async () => {
    const request = prepareRequest('recorded');

    await expect(createService(true).adopt(request)).rejects.toThrow('a later step failed');

    const [, read] = await migrateModule.adoptionWorkspaceService.reopenScratchClone(
      request.repositoryPath,
      request.startDirectory,
    );
    expect(read).toEqual(record);
  });

  it('deletes the scratch clone when a step throws before any adoption is recorded', async () => {
    const request = prepareRequest('unrecorded');

    await expect(createService(false).adopt(request)).rejects.toThrow('a later step failed');

    expect(existsSync(join(request.startDirectory, '.stainlex', 'adopt', 'unrecorded'))).toBe(
      false,
    );
  });
});
