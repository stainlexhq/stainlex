import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import type { IWorkflowTriggers } from './interfaces/ci-workflow.interface.ts';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const workflow = parse(
  readFileSync(join(repositoryRoot, '.github/workflows/pr-source-branch.yml'), 'utf8'),
) as IWorkflowTriggers;
const job = workflow.jobs['source-branch'];

/** The `run` script of the workflow's one step. */
const script = job?.steps?.[0]?.run ?? '';

/**
 * Runs the workflow's check script with bash for a pull request's source branch.
 *
 * @param headRef - the branch the pull request comes from (`github.head_ref`).
 * @returns the script's exit status.
 */
function runCheck(headRef: string): number | null {
  return spawnSync(
    'bash',
    [
      '-c',
      `export HEAD_REF='${headRef}'
${script}`,
    ],
    {
      encoding: 'utf8',
    },
  ).status;
}

describe('the Source branch workflow', () => {
  it('runs on pull requests into main, and when dispatched for the release PR, with no permissions', () => {
    expect(workflow.on).toEqual({ pull_request: { branches: ['main'] }, workflow_dispatch: null });
    expect(workflow.permissions).toEqual({});
    expect(job?.name).toBe('Source branch');
  });

  it('uses no action and reads the branch name through the environment', () => {
    expect(job?.steps).toHaveLength(1);
    expect(job?.steps?.[0]?.uses).toBeUndefined();
    expect(script).not.toMatch(/\$\{\{/u);
    expect(job?.steps?.[0]?.env.HEAD_REF).toMatch(
      /^\$\{\{ github\.head_ref \|\| github\.ref_name \}\}$/u,
    );
  });

  it.each([
    'release/1.2',
    'release/0.2',
    'hotfix/x',
    'hotfix/fix-crash',
    'release-please--branches--main--components--@stainlex/cli',
  ])('accepts %s', (branch) => {
    expect(runCheck(branch)).toBe(0);
  });

  it.each([
    'develop',
    'feature/x',
    'fix/x',
    'main',
    'dependabot/npm_and_yarn/vitest-4.0.0',
    'releases/1.2',
    'my-release/1.2',
    'hotfix',
    '',
  ])('rejects %j', (branch) => {
    expect(runCheck(branch)).not.toBe(0);
  });
});
