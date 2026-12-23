import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { IntegrateRepoInvalidException } from '../exceptions/integrate-repo-invalid.exception.js';
import {
  createRepository,
  git,
  gitExecutable,
  RecordingProcessRunner,
} from './git-fixture.spec-support.js';
import { GeneratedBranchService } from './generated-branch.service.js';
import { GitRepositoryService } from './git-repository.service.js';
import { ProductionCloneService } from './production-clone.service.js';

let scratchDirectory: string;
let clonePath: string;
let service: ProductionCloneService;

/**
 * Runs `assertClone` for the typescript target and returns what it threw.
 *
 * @param outputPath - the directory to check.
 * @param productionRepo - the target's `production_repo`.
 * @returns the thrown error, or `null` when the directory is a clone.
 */
async function check(outputPath: string, productionRepo: string | null): Promise<unknown> {
  return service
    .assertClone({ target: 'typescript', outputPath, productionRepo })
    .then(() => null)
    .catch((error: unknown) => error);
}

/**
 * Expects a refusal with exit `2` whose message holds the reason.
 *
 * @param error - what `check` returned.
 * @param reason - text the message must contain.
 */
function expectInvalid(error: unknown, reason: string): void {
  expect(error).toBeInstanceOf(IntegrateRepoInvalidException);
  if (error instanceof IntegrateRepoInvalidException) {
    expect(error.exitCode).toBe(2);
    expect(error.message).toContain(reason);
  }
}

describe('ProductionCloneService', () => {
  beforeEach(() => {
    scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-production-clone-spec-'));
    const remotePath = join(scratchDirectory, 'remotes', 'acme', 'sdk.git');
    mkdirSync(remotePath, { recursive: true });
    git(remotePath, ['init', '--quiet', '--bare', '--initial-branch=main']);
    clonePath = createRepository(scratchDirectory, 'clone', 'main', [['seed.txt', 's\n']]);
    git(clonePath, ['remote', 'add', 'origin', remotePath]);
    git(clonePath, ['branch', 'generated']);
    const runner = new RecordingProcessRunner();
    service = new ProductionCloneService(
      new GitRepositoryService(runner, gitExecutable),
      new GeneratedBranchService(runner, gitExecutable),
    );
  });

  afterEach(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('accepts a clone whose origin ends in org/repo, with or without #branch', async () => {
    expect(await check(clonePath, 'acme/sdk')).toBeNull();
    expect(await check(clonePath, 'ACME/sdk#release')).toBeNull();
  });

  it('accepts https and scp-style origins', async () => {
    git(clonePath, ['remote', 'set-url', 'origin', 'https://github.com/acme/sdk.git']);
    expect(await check(clonePath, 'acme/sdk')).toBeNull();
    git(clonePath, ['remote', 'set-url', 'origin', 'git@github.com:acme/sdk.git']);
    expect(await check(clonePath, 'acme/sdk')).toBeNull();
  });

  it.each([
    ['another repository', 'acme/other', 'not acme/other'],
    ['no production_repo', null, 'is not set'],
    ['a bare repo name', 'sdk', 'is not org/repo[#branch]'],
    ['a backslash in the owner (R45)', 'a\b/c', 'is not org/repo[#branch]'],
    ['a drive-like owner (R45)', 'c:/x', 'is not org/repo[#branch]'],
    ['a dot-only owner (R45)', '../x', 'is not org/repo[#branch]'],
    ['a dot-only name (R45)', 'acme/..', 'is not org/repo[#branch]'],
  ])('refuses %s', async (_name, productionRepo, reason) => {
    const error = await check(clonePath, productionRepo);

    expectInvalid(error, reason);
  });

  it('refuses an origin that only ends in the same letters', async () => {
    git(clonePath, ['remote', 'set-url', 'origin', 'https://github.com/notacme/sdk.git']);

    expect(await check(clonePath, 'acme/sdk')).toBeInstanceOf(IntegrateRepoInvalidException);
  });

  it('refuses a missing directory, a plain subdirectory of a clone and a non-repository', async () => {
    const subdirectory = join(clonePath, 'sub');
    mkdirSync(subdirectory);
    const plain = join(scratchDirectory, 'plain');
    mkdirSync(plain);

    expect(await check(join(scratchDirectory, 'missing'), 'acme/sdk')).toBeInstanceOf(
      IntegrateRepoInvalidException,
    );
    expect(await check(subdirectory, 'acme/sdk')).toBeInstanceOf(IntegrateRepoInvalidException);
    expect(await check(plain, 'acme/sdk')).toBeInstanceOf(IntegrateRepoInvalidException);
  });

  it('refuses a clone with no origin', async () => {
    git(clonePath, ['remote', 'remove', 'origin']);

    expectInvalid(await check(clonePath, 'acme/sdk'), "no 'origin' remote");
  });

  it('accepts a clone with no generated branch (the commit creates it) and refuses one with generated checked out', async () => {
    git(clonePath, ['branch', '--delete', 'generated']);
    const missing = await check(clonePath, 'acme/sdk');
    git(clonePath, ['switch', '--quiet', '--create', 'generated']);
    const checkedOut = await check(clonePath, 'acme/sdk');

    expect(missing).toBeNull();
    expectInvalid(checkedOut, "'generated' branch is checked out");
  });
});
