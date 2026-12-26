import { ConfigFileNotFoundException } from '@stainlex/config';
import { FailOnThreshold } from '@stainlex/diagnostics';
import type { GitRepositoryService } from '@stainlex/repo';
import { describe, expect, it, vi } from 'vitest';

import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IDiffRequest } from '../interfaces/i-diff-request.js';
import type { BuildService } from './build.service.js';
import { DiffSideBuildService } from './diff-side-build.service.js';
import type { WorkspaceRelativePathService } from './workspace-relative-path.service.js';

/** A diff request whose head is the working tree and whose base is a revision. */
const request: IDiffRequest = {
  startDirectory: process.cwd(),
  configOverride: null,
  specOverrides: [],
  isVerbose: false,
  allowRemoteRefs: false,
  failOn: FailOnThreshold.never,
  base: 'main',
  head: null,
  isBreaking: true,
  sdkRepository: null,
};

/** Builds the service over a build that records its request and then fails, which stops the side early. */
function createService(error: Error = new Error('stop after discovery')): {
  service: DiffSideBuildService;
  requests: IBuildRequest[];
} {
  const requests: IBuildRequest[] = [];
  const buildService = {
    buildWithModel: vi.fn((buildRequest: IBuildRequest) => {
      requests.push(buildRequest);
      return Promise.resolve({ outcome: { error } });
    }),
  } as unknown as BuildService;
  const git = {
    resolveTopLevel: vi.fn(() => Promise.resolve(process.cwd())),
    archiveRevision: vi.fn(() => Promise.resolve()),
  } as unknown as GitRepositoryService;
  const service = new DiffSideBuildService(
    buildService,
    git,
    {} as unknown as WorkspaceRelativePathService,
  );
  return { service, requests };
}

describe('DiffSideBuildService', () => {
  it('marks a revision side as a historical revision so it reads a pre-migration base', async () => {
    const { service, requests } = createService();

    await expect(service.build(request, 'base', process.cwd())).rejects.toThrow('stop after');

    expect(requests[0]?.isHistoricalRevision).toBe(true);
  });

  it('names the revision that holds no config, and never tells the user to run init in it', async () => {
    const { service } = createService(new ConfigFileNotFoundException('/scratch/stainlex.yml'));
    const configRequest = { ...request, configOverride: 'stainlex.yml' };

    await expect(service.build(configRequest, 'base', process.cwd())).rejects.toMatchObject({
      code: 'revisionConfigNotFound',
      message:
        'The base of the diff, main, has no config at stainlex.yml, so there is nothing to compare. Name a revision that has one.',
    });
    await expect(service.build(configRequest, 'head', process.cwd())).rejects.toMatchObject({
      code: 'configFileNotFound',
    });
  });

  it('never marks the working-tree side as historical', async () => {
    const { service, requests } = createService();

    await expect(service.build(request, 'head', process.cwd())).rejects.toThrow('stop after');

    expect(requests[0]?.isHistoricalRevision).toBe(false);
  });
});
