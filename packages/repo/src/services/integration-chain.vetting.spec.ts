import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IIntegratedTreeCheckOutcome } from '../interfaces/i-integrated-tree-check-outcome.js';
import type { IIntegratedTreeCheckRequest } from '../interfaces/i-integrated-tree-check-request.js';
import type { IIntegratedTreeCheck } from '../ports/integrated-tree-check.port.js';
import { git } from './git-fixture.spec-support.js';
import {
  apiFile,
  chainRequest,
  collector,
  commitOn,
  customFile,
  listCodes,
  printed,
  remotePath,
  repositoryPath,
  resetCollector,
  scratchDirectory,
  service,
  setUpChainFixture,
  tearDownChainFixture,
} from './integration-chain-fixture.spec-support.js';

/** The custom file's path, which no generated commit has. */
const [customPath] = customFile;

/** What the custom file holds once the human fixed it against the renamed generated code. */
const fixedCustom = 'export const custom = "fixed";\n';

/**
 * A type check that flags the custom file when the generated API's last line is `renamed` and the
 * custom file was not fixed, as a renamed export a custom file imports would; and throws on a tree
 * whose last line is `throws`, as a check that cannot run would.
 */
class RenameCheck implements IIntegratedTreeCheck {
  /** How many trees it checked. */
  checkCount = 0;

  /** {@inheritDoc IIntegratedTreeCheck.check} */
  check(request: IIntegratedTreeCheckRequest): Promise<IIntegratedTreeCheckOutcome> {
    this.checkCount += 1;
    const api = readFileSync(join(request.treeDirectory, 'src/api.ts'), 'utf8');
    if (api.includes("f = 'throws'")) {
      return Promise.reject(new Error('the check timed out'));
    }
    const customFilePath = join(request.treeDirectory, customPath);
    const isCustomBroken =
      api.includes("f = 'renamed'") &&
      existsSync(customFilePath) &&
      !readFileSync(customFilePath, 'utf8').includes('fixed');
    const flaggedPaths = isCustomBroken ? [customPath] : [];
    return Promise.resolve({
      isPassed: !isCustomBroken,
      command: 'tsc --noEmit -p tsconfig.json',
      outputExcerpt: isCustomBroken ? `${customPath}(1,1): error TS2724` : '',
      flaggedPaths,
      errors: flaggedPaths.map((path) => `${path}: error TS2724`),
      unresolvedModuleErrors: [],
      isUnresolvedImportCascading: false,
      isCheckedAgainstDependency: false,
      treeModuleNames: [],
    });
  }
}

/**
 * Runs the chain with a rename check, as `build --integrate` does.
 *
 * @param committedGenerated - what the build committed, or `null`.
 * @param isPushing - `--push`.
 * @param treeCheck - the check, a fresh one by default.
 * @returns whether the integration held.
 */
function integrateVetted(
  committedGenerated: string | null,
  isPushing = true,
  treeCheck: RenameCheck = new RenameCheck(),
): Promise<boolean> {
  return service.integrate(chainRequest({ committedGenerated, isPushing, treeCheck }), collector);
}

/**
 * Merges the vetting review on the "forge": a second clone merges the review head cleanly, then, when
 * asked, fixes the custom file in a commit of its own on the review's base branch, and pushes.
 *
 * @param isFixing - whether the human fixes the custom file.
 * @param alsoEdited - other files the human's fix commit rewrites.
 * @returns the review base branch's new tip.
 */
function mergeVetReviewOnForge(
  isFixing: boolean,
  alsoEdited: ReadonlyArray<[string, string]> = [],
): string {
  const human = join(scratchDirectory, 'human');
  git(scratchDirectory, ['clone', '--quiet', remotePath, human]);
  git(human, ['checkout', '--quiet', 'integrated--merge-conflict']);
  git(human, ['merge', '--quiet', '--no-edit', 'origin/generated--merge-conflict']);
  if (isFixing) {
    writeFileSync(join(human, customPath), fixedCustom);
    alsoEdited.forEach(([path, content]) => writeFileSync(join(human, path), content));
    git(human, ['commit', '--quiet', '--all', '-m', 'make custom code compile']);
  }
  git(human, ['push', '--quiet', 'origin', 'integrated--merge-conflict']);
  git(repositoryPath, ['fetch', '--quiet', 'origin']);
  return git(human, ['rev-parse', 'HEAD']);
}

beforeEach(setUpChainFixture);

afterEach(tearDownChainFixture);

describe('IntegrationChainService post-merge vetting (task 570-V fix round 1)', () => {
  it('opens a marked review worded for a clean merge, naming the flagged custom file', async () => {
    const renaming = commitOn('generated', [apiFile('v0', 'renamed')], 'rename');

    expect(await integrateVetted(renaming)).toBe(true);

    expect(listCodes().sort()).toEqual(['Repo/ConflictPrOpened', 'Repo/MergeVetFailed']);
    const trailers = git(repositoryPath, [
      'log',
      '-1',
      '--format=%(trailers:only)',
      'integrated--merge-conflict',
    ]);
    expect(trailers).toContain(`Stainlex-Conflicting-Path: ${customPath}`);
    expect(trailers).toContain('Stainlex-Review-Reason: merge-vet');
    const body = printed.join('\n');
    expect(body).toContain('merges cleanly');
    expect(body).toContain(`- \`${customPath}\``);
    expect(body).toContain('custom code included');
  });

  it('resumes a vetting review fixed only in the custom file, accepting the fix, and lands it', async () => {
    const renaming = commitOn('generated', [apiFile('v0', 'renamed')], 'rename');
    await integrateVetted(renaming);
    const resolution = mergeVetReviewOnForge(true);
    resetCollector();

    expect(await integrateVetted(null)).toBe(true);

    expect(listCodes()).not.toContain('Repo/CustomCodeChanged');
    expect(listCodes()).not.toContain('Repo/MergeVetFailed');
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(resolution);
    expect(git(repositoryPath, ['show', `next:${customPath}`])).toBe(fixedCustom.trimEnd());
    expect(git(remotePath, ['rev-parse', 'next'])).toBe(resolution);
    expect(git(repositoryPath, ['branch', '--list', '*--merge-conflict'])).toBe('');
  });

  it('keeps a vetting review open when its merged resolution still fails, with no reset', async () => {
    const renaming = commitOn('generated', [apiFile('v0', 'renamed')], 'rename');
    await integrateVetted(renaming);
    const nextBefore = git(repositoryPath, ['rev-parse', 'next']);
    const resolution = mergeVetReviewOnForge(false);
    resetCollector();

    expect(await integrateVetted(null)).toBe(true);

    expect(listCodes()).toEqual(['Repo/MergeVetFailed']);
    expect(collector.list()[0]?.message).toContain('still fails');
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextBefore);
    expect(git(remotePath, ['rev-parse', 'integrated--merge-conflict'])).toBe(resolution);
    expect(git(repositoryPath, ['rev-parse', 'generated--merge-conflict'])).toBe(renaming);
  });

  it('does not vet again a kept review whose resolution next already holds and the record checked', async () => {
    const renaming = commitOn('generated', [apiFile('v0', 'renamed')], 'rename');
    await integrateVetted(renaming);
    const resolution = mergeVetReviewOnForge(true);
    expect(await integrateVetted(null, false)).toBe(true);
    expect(listCodes()).toContain('Repo/ConflictPrCloseDeferred');
    const check = new RenameCheck();
    resetCollector();

    expect(await integrateVetted(null, false, check)).toBe(true);

    expect(check.checkCount).toBe(0);
    expect(listCodes()).not.toContain('Repo/MergeVetFailed');
    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(resolution);
  });

  it('accepts only the listed custom files on resume, so an unlisted custom edit is still a violation', async () => {
    const otherPath = 'src/lib/other.ts';
    commitOn('next', [[otherPath, 'export const other = 1;\n']], 'other custom code');
    const renaming = commitOn('generated', [apiFile('v0', 'renamed')], 'rename');
    await integrateVetted(renaming);
    mergeVetReviewOnForge(true, [[otherPath, 'export const other = 2;\n']]);
    resetCollector();

    expect(await integrateVetted(null)).toBe(false);

    expect(listCodes()).toContain('Repo/CustomCodeChanged');
    expect(
      collector.list().find(({ code }) => code === 'Repo/CustomCodeChanged')?.message,
    ).toContain(otherPath);
  });

  it('sets next back to its tip before the run when a check throws on a later pick', async () => {
    const nextBefore = git(repositoryPath, ['rev-parse', 'next']);
    commitOn('generated', [apiFile('v0', 'v1')], 'build 1');
    const throwing = commitOn('generated', [apiFile('v0', 'throws')], 'build 2');

    await expect(integrateVetted(throwing)).rejects.toThrow('the check timed out');

    expect(git(repositoryPath, ['rev-parse', 'next'])).toBe(nextBefore);
    expect(git(remotePath, ['rev-parse', 'next'])).toBe(nextBefore);
  });
});
