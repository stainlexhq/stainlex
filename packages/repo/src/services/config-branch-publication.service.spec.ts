import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { mergeGrammarSources } from '../constants/merge-grammar-sources.constant.js';
import { ConfigBranchRefusedException } from '../exceptions/config-branch-refused.exception.js';
import { PushRejectedException } from '../exceptions/push-rejected.exception.js';
import type { IConfigBranchRequest } from '../interfaces/i-config-branch-request.js';
import { ConfigBranchService } from './config-branch.service.js';
import { ConflictResolutionService } from './conflict-resolution.service.js';
import { ConflictReviewService } from './conflict-review.service.js';
import { CustomCodeInvariantService } from './custom-code-invariant.service.js';
import { GeneratedBranchService } from './generated-branch.service.js';
import { GitBranchService } from './git-branch.service.js';
import { commitFiles, git, gitExecutable } from './git-fixture.spec-support.js';
import { GitRepositoryService } from './git-repository.service.js';
import { UnreachableGo } from './go-merge.spec-support.js';
import {
  apiFile,
  assertNoBlindForce,
  cloneRemote,
  collector,
  listRemoteBranches,
  PassingTreeCheck,
  printed,
  remotePath,
  runner,
  setUpChainFixture,
  tearDownChainFixture,
} from './integration-chain-fixture.spec-support.js';
import { LocalGitHost } from './local.git-host.js';
import { MergeChainService } from './merge-chain.service.js';

/** The config branch every test builds, and the release branch of the SDK. */
const configBranch = 'feature-x';
const releaseBranch = 'main';

/** What a build of {@link configBranch} pushes, beside the fixture's own branches. */
const pushedBranches = ['codegen/feature-x', 'feature-x', 'integrated/feature-x'];
const fixtureBranches = ['generated', 'main', 'next'];

/** Wires the service over real git, as the composition root does. */
function createConfigBranchService(): ConfigBranchService {
  const repositoryService = new GitRepositoryService(runner, gitExecutable);
  const branches = new GitBranchService(runner, gitExecutable);
  return new ConfigBranchService(
    {
      git: repositoryService,
      branches,
      generatedBranchService: new GeneratedBranchService(runner, gitExecutable),
      mergeChain: new MergeChainService(repositoryService),
      invariant: new CustomCodeInvariantService(repositoryService),
      conflictReview: new ConflictReviewService(
        repositoryService,
        branches,
        new LocalGitHost((line) => printed.push(line)),
      ),
    },
    new ConflictResolutionService(mergeGrammarSources, new UnreachableGo(), new UnreachableGo()),
  );
}

describe('ConfigBranchPublicationService', () => {
  let service: ConfigBranchService;

  /** A fresh runner's clone: only `main` is a local branch. */
  function startRunner(name: string): IConfigBranchRequest {
    return {
      repositoryPath: cloneRemote(name),
      target: 'typescript',
      configBranch,
      parentBranch: 'next',
    };
  }

  /** One pushing build of the config branch in a runner's clone, as `build` mode runs it. */
  async function buildAndPush(request: IConfigBranchRequest, marker: string): Promise<void> {
    const { repositoryPath } = request;
    await service.publication.assertPushable(request, releaseBranch);
    git(repositoryPath, ['branch', '--force', 'next', 'origin/next']);
    const names = await service.prepare(request);
    git(repositoryPath, ['checkout', '--quiet', names.codegenBranch]);
    const commit = commitFiles(repositoryPath, [apiFile('v0', marker)], `build ${marker}`);
    git(repositoryPath, ['checkout', '--quiet', 'main']);
    await service.integrate(request, commit, new PassingTreeCheck(), collector);
    await service.publication.push(request);
  }

  /** Commits custom code on the pushed config branch from another clone, as a person does. */
  function pushCustomCode(name: string): string {
    const person = cloneRemote(name);
    git(person, ['checkout', '--quiet', configBranch]);
    const commit = commitFiles(person, [[`src/lib/${name}.ts`, 'export {};\n']], name);
    git(person, ['push', '--quiet', 'origin', configBranch]);
    return commit;
  }

  const remoteTip = (branch: string): string => git(remotePath, ['rev-parse', branch]);

  beforeEach(() => {
    setUpChainFixture();
    service = createConfigBranchService();
  });

  afterEach(tearDownChainFixture);

  it('pushes the three branches of the config branch and moves no other, never by force', async () => {
    const before = fixtureBranches.map(remoteTip);

    await buildAndPush(startRunner('runner-1'), 'one');

    expect(listRemoteBranches()).toEqual([...pushedBranches, ...fixtureBranches].sort());
    expect(fixtureBranches.map(remoteTip)).toEqual(before);
    expect(remoteTip(configBranch)).toBe(remoteTip('integrated/feature-x'));
    assertNoBlindForce();
  });

  it('a second build on a fresh runner goes on from the first and leaves the custom code of a person alone', async () => {
    await buildAndPush(startRunner('runner-1'), 'one');
    const [codegen, integrated] = ['codegen/feature-x', 'integrated/feature-x'].map(remoteTip);
    const customCode = pushCustomCode('person');

    await buildAndPush(startRunner('runner-2'), 'two');

    expect(remoteTip('codegen/feature-x^')).toBe(codegen);
    expect(remoteTip('integrated/feature-x^')).toBe(integrated);
    expect(remoteTip(configBranch)).toBe(customCode);
  });

  it('pushes nothing when somebody pushed to the config branch during a build that moves it', async () => {
    await buildAndPush(startRunner('runner-1'), 'one');
    const late = startRunner('runner-2');
    const customCode = pushCustomCode('person');
    const codegen = remoteTip('codegen/feature-x');

    await expect(buildAndPush(late, 'two')).rejects.toBeInstanceOf(PushRejectedException);

    expect(remoteTip(configBranch)).toBe(customCode);
    expect(remoteTip('codegen/feature-x')).toBe(codegen);
    assertNoBlindForce();
  });

  it('pushes none of the three when the forge protects the config branch', async () => {
    writeFileSync(
      join(remotePath, 'hooks', 'update'),
      `#!/bin/sh\n[ "$1" != refs/heads/${configBranch} ]\n`,
      { mode: 0o755 },
    );

    await expect(buildAndPush(startRunner('runner-1'), 'one')).rejects.toBeInstanceOf(
      PushRejectedException,
    );

    expect(listRemoteBranches()).toEqual(fixtureBranches);
  });

  it.each([
    ['the release branch, before it exists', 'stable', 'stable', 'it is the release branch'],
    ['the default branch of origin', 'trunk', 'main', "it is the default branch of 'origin'"],
    ['a branch no build pushed', 'theirs', 'main', 'so no build pushed it'],
  ])('refuses %s', async (_case, name, release, reason) => {
    git(remotePath, ['branch', 'trunk', 'main']);
    git(remotePath, ['branch', 'integrated/trunk', 'main']);
    git(remotePath, ['branch', 'theirs', 'main']);
    git(remotePath, ['symbolic-ref', 'HEAD', 'refs/heads/trunk']);
    const request = { ...startRunner('runner-1'), configBranch: name };

    const refusal = service.publication.assertPushable(request, release);

    await expect(refusal).rejects.toBeInstanceOf(ConfigBranchRefusedException);
    await expect(refusal).rejects.toThrow(reason);
  });

  it('a fresh runner merges the config branch only once its branches are taken from origin', async () => {
    await buildAndPush(startRunner('runner-1'), 'one');
    pushCustomCode('person');
    const request = startRunner('runner-2');
    git(request.repositoryPath, ['branch', 'next', 'origin/next']);
    git(request.repositoryPath, ['branch', 'generated', 'origin/generated']);
    const merge = (): Promise<boolean> =>
      service.mergeIntoParent(
        request,
        { treeCheck: new PassingTreeCheck(), isPushing: true },
        collector,
      );

    await expect(merge()).rejects.toThrow('it has not been built yet');
    await service.publication.ensureLocalBranches(request.repositoryPath, configBranch);

    expect(await merge()).toBe(true);
    expect(git(remotePath, ['ls-tree', '--name-only', 'next', '--', 'src/lib/person.ts'])).toBe(
      'src/lib/person.ts',
    );
  });
});
