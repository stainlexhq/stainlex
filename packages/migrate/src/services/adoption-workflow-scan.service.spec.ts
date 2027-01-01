import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { GitRepositoryService, hostedStainlessIdentifiers } from '@stainlex/repo';
import { afterAll, describe, expect, it } from 'vitest';

import { buildStainlessRepository } from '../../../../test/support/stainless-repo-builder.mjs';
import { redactedPathSegment } from '../constants/adoption-workflow-scan.constant.js';
import { AdoptionLayoutService } from './adoption-layout.service.js';
import { AdoptionWorkflowScanService } from './adoption-workflow-scan.service.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-adoption-workflow-scan-'));
const gitRepositoryService = new GitRepositoryService(new SpawnProcessRunner(), gitExecutable);
const layoutService = new AdoptionLayoutService({ gitRepositoryService });
const service = new AdoptionWorkflowScanService({ gitRepositoryService });
const checkerPath = fileURLToPath(
  new URL('../../../../tools/check-no-hosted-stainless.mjs', import.meta.url),
);

/** The hosted names, spelled only in the allowed constants file (P8), so this spec never holds them. */
const [stagingOrgName = '', , apiKeyName = ''] = hostedStainlessIdentifiers;
const apiKeySecret = apiKeyName.toUpperCase();

/** One scan's result, read the way `adopt` reads it: in a scratch clone, never in place (P5). */
interface IScan {
  diagnostics: readonly IDiagnostic[];
  clonePath: string;
  integratedCommit: string;
}

/** Runs git in a repository as the customer and returns stdout, trimmed. */
function git(repositoryPath: string, ...gitArguments: string[]): string {
  const child = spawnSync(
    gitExecutable,
    ['-C', repositoryPath, '-c', 'core.autocrlf=false', ...gitArguments],
    {
      encoding: 'utf8',
      env: {
        GIT_AUTHOR_NAME: 'customer',
        GIT_AUTHOR_EMAIL: 'customer@example.invalid',
        GIT_COMMITTER_NAME: 'customer',
        GIT_COMMITTER_EMAIL: 'customer@example.invalid',
      },
    },
  );
  if (child.status !== 0) {
    throw new Error(`git ${gitArguments.join(' ')} failed: ${child.stderr}`);
  }
  return child.stdout.trim();
}

/** Writes files into a working tree and commits them on its checked-out branch. */
function commit(repositoryPath: string, files: ReadonlyArray<[string, string]>): void {
  for (const [path, content] of files) {
    mkdirSync(dirname(join(repositoryPath, path)), { recursive: true });
    writeFileSync(join(repositoryPath, path), content);
  }
  git(repositoryPath, 'add', '--all');
  git(repositoryPath, 'commit', '--quiet', '-m', 'files');
}

/**
 * Builds a Stainless repository whose `generated` branch adds `generatedFiles`, integrated into
 * `next` by a cherry-pick (as the builder integrates every generated commit), and whose `next`
 * then adds `customFiles`.
 */
function buildRepository(
  name: string,
  generatedFiles: ReadonlyArray<[string, string]>,
  customFiles: ReadonlyArray<[string, string]>,
): string {
  const { workingPath } = buildStainlessRepository(scratchDirectory, name);
  git(workingPath, 'checkout', '--quiet', 'generated');
  commit(workingPath, generatedFiles);
  git(workingPath, 'checkout', '--quiet', 'next');
  git(workingPath, 'cherry-pick', 'generated');
  commit(workingPath, customFiles);
  return workingPath;
}

/** Clones the repository as `adopt` does, detects its layout and scans it. */
async function scan(sourcePath: string): Promise<IScan> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const clonePath = mkdtempSync(join(scratchDirectory, 'scratch-clone-'));
  await gitRepositoryService.clones.cloneAllRefs(sourcePath, clonePath);
  const { layout } = await layoutService.detect({ repositoryPath: clonePath, collector });
  if (layout === null) {
    throw new Error('the fixture was refused by the layout step');
  }
  await service.scan({ repositoryPath: clonePath, layout, collector });
  const integratedCommit = await gitRepositoryService.resolveRevision(
    clonePath,
    layout.integratedRef,
  );
  return { diagnostics: collector.list(), clonePath, integratedCommit };
}

/** Runs the F46 acceptance 5 check over the integrated tree's `.github`, written out from git. */
async function runAcceptanceCheck(result: IScan): Promise<number | null> {
  const treePath = join(result.clonePath, '..', `${result.integratedCommit.slice(0, 12)}-tree`);
  await gitRepositoryService.archiveRevision(result.clonePath, result.integratedCommit, treePath);
  const child = spawnSync(
    process.execPath,
    [checkerPath, '--sdk-output', '--root', join(treePath, '.github')],
    { encoding: 'utf8' },
  );
  return child.status;
}

const generatedPublishWorkflow: [string, string] = [
  '.github/workflows/publish-npm.yml',
  `name: publish\nenv:\n  ${apiKeySecret}: \${{ secrets.${apiKeySecret} }}\n`,
];

describe('AdoptionWorkflowScanService', () => {
  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it(`raises once for ${apiKeySecret} in a custom workflow`, async () => {
    const sourcePath = buildRepository(
      'custom-key',
      [generatedPublishWorkflow],
      [
        [
          '.github/workflows/sync.yml',
          `name: sync\non: push\nenv:\n  KEY: \${{ secrets.${apiKeySecret} }} # ${apiKeySecret}\n`,
        ],
      ],
    );

    const result = await scan(sourcePath);

    expect(result.diagnostics).toHaveLength(1);
    const [diagnostic] = result.diagnostics;
    expect(diagnostic?.code).toBe('Adoption/HostedReferenceInCustomCode');
    expect(diagnostic?.severity).toBe(DiagnosticSeverity.error);
    expect(diagnostic?.message).toBe(
      '.github/workflows/sync.yml:4 names a hosted Stainless identifier in custom code outside the generated tree, which adoption may not rewrite.',
    );
    expect(diagnostic?.message.toLowerCase()).not.toContain(apiKeyName);
    // The generated workflow names it too, and is left to G1; the acceptance check sees both.
    expect(await runAcceptanceCheck(result)).toBe(1);
  });

  it('does not scan CHANGELOG.md', async () => {
    const sourcePath = buildRepository(
      'changelog',
      [['.github/workflows/ci.yml', 'name: ci\non: push\n']],
      [
        ['CHANGELOG.md', `# Changelog\n\n- moved off ${stagingOrgName} and ${apiKeySecret}\n`],
        ['.github/workflows/sync.yml', 'name: sync\non: push\n'],
      ],
    );

    const result = await scan(sourcePath);

    expect(result.diagnostics).toEqual([]);
    expect(await runAcceptanceCheck(result)).toBe(0);
  });

  it('passes a clean N1', async () => {
    const sourcePath = buildRepository(
      'clean',
      [['.github/workflows/publish-npm.yml', 'name: publish\non: release\n']],
      [['.github/workflows/sync.yml', 'name: sync\non: push\n']],
    );

    const result = await scan(sourcePath);

    expect(result.diagnostics).toEqual([]);
    expect(await runAcceptanceCheck(result)).toBe(0);
  });

  it('raises at a hosted name a customer added to a generated workflow, and reads only the clone', async () => {
    const sourcePath = buildRepository(
      'edited-generated',
      [['.github/workflows/publish-npm.yml', 'name: publish\non: release\n']],
      [
        [
          '.github/workflows/publish-npm.yml',
          `name: publish\non: release\n# see https://github.com/${stagingOrgName.toUpperCase()}/x\n`,
        ],
      ],
    );
    const statusBefore = git(sourcePath, 'status', '--porcelain', '--untracked-files=all');

    const result = await scan(sourcePath);

    expect(result.diagnostics.map(({ message }) => message.split(' ')[0])).toEqual([
      '.github/workflows/publish-npm.yml:3',
    ]);
    expect(git(sourcePath, 'status', '--porcelain', '--untracked-files=all')).toBe(statusBefore);
  });

  it('never prints a hosted name through the path of the workflow that holds one', async () => {
    const hostedDirectory = `${stagingOrgName.toUpperCase()}-jobs`;
    const sourcePath = buildRepository(
      'hosted-path',
      [['.github/workflows/ci.yml', 'name: ci\non: push\n']],
      [
        [
          `.github/${hostedDirectory}/${stagingOrgName}-sync.yml`,
          `name: sync\nenv:\n  KEY: \${{ secrets.${apiKeySecret} }}\n`,
        ],
      ],
    );

    const result = await scan(sourcePath);

    expect(result.diagnostics.map(({ message }) => message.split(' names ')[0])).toEqual([
      `.github/${redactedPathSegment}/${redactedPathSegment}:3`,
    ]);
    const lowerMessage = result.diagnostics
      .map(({ message }) => message)
      .join('\n')
      .toLowerCase();
    expect(lowerMessage).not.toContain(stagingOrgName);
    expect(lowerMessage).not.toContain(apiKeyName);
  });
});
