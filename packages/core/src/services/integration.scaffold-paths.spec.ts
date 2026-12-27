import {
  GeneratedCommitService,
  IntegrationChainService,
  ProductionCloneService,
  UserScaffoldService,
} from '@stainlex/repo';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { createAcmeBuildRequest } from './acme-model.spec-support.js';
import { TargetBuildService } from './target-build.service.js';

/** The acme M0 fixture, which this spec only reads: the build and git steps are stubbed. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/**
 * `build --integrate` hands each target's scaffold files to its generated commit, which protects
 * them (M20 task 1543).
 */
describe('build --integrate with scaffold files', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("passes the written target's scaffold files to the generated commit", async () => {
    const scaffoldPaths = ['astro.config.mjs', 'package.json'];
    const ownedOutput = {
      ownedPaths: ['src/stainlex/'],
      scaffoldFiles: scaffoldPaths.map((path) => ({
        path,
        content: '',
        scaffold: { presentWhenAnyOf: [] },
      })),
    };
    vi.spyOn(UserScaffoldService.prototype, 'findKept').mockResolvedValue(
      ownedOutput.scaffoldFiles
        .filter(({ path }) => path === 'package.json')
        .map((file) => ({ file, text: '', isDeletedByUser: false })),
    );
    vi.spyOn(ProductionCloneService.prototype, 'assertClone').mockResolvedValue();
    vi.spyOn(IntegrationChainService.prototype, 'prepareIntegratedBranch').mockResolvedValue(
      'next',
    );
    vi.spyOn(IntegrationChainService.prototype, 'integrate').mockResolvedValue(true);
    vi.spyOn(TargetBuildService.prototype, 'buildTargets').mockImplementation((inputs) =>
      Promise.resolve({
        writtenTargets: [
          {
            target: 'typescript',
            outputPath: inputs.targetOutputPaths[0]?.outputPath ?? '',
            fileCount: 2,
            hasCheckCommands: false,
            uncheckedReason: null,
            ownedOutput,
          },
        ],
        failedTargets: [],
        error: null,
      }),
    );
    const commit = vi.spyOn(GeneratedCommitService.prototype, 'commit').mockResolvedValue(null);
    const core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });

    const outcome = await core.build({
      ...createAcmeBuildRequest(fixtureDirectory),
      isIntegrating: true,
    });

    expect(outcome.error).toBeNull();
    expect(commit.mock.calls.map(([request]) => request.scaffold)).toEqual([
      {
        ownedPaths: ['src/stainlex/'],
        scaffoldPaths,
        userScaffoldPaths: ['package.json'],
      },
    ]);
  });
});
