import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const repositoryRoot = join(import.meta.dirname, '..');

/** One step of a workflow job. */
interface IWorkflowStep {
  readonly name?: string;
  readonly run?: string;
  readonly env?: Readonly<Record<string, string>>;
}

/** The part of the back-merge workflow the checks read. */
interface IBackMergeWorkflow {
  readonly on: { readonly push: { readonly branches: readonly string[] } };
  readonly permissions: Readonly<Record<string, string>>;
  readonly concurrency: { readonly group: string; readonly 'cancel-in-progress': boolean };
  readonly jobs: Readonly<Record<string, { readonly steps: readonly IWorkflowStep[] }>>;
}

const workflow = parse(
  readFileSync(join(repositoryRoot, '.github/workflows/back-merge.yml'), 'utf8'),
) as IBackMergeWorkflow;
const workflowSteps = Object.values(workflow.jobs).flatMap((job) => job.steps);
const backMergeStep = workflowSteps.find(
  (candidate) => candidate.name === 'Open the main to develop back-merge PR',
);

describe('the back-merge workflow', () => {
  it('serialises runs per ref without cancelling one in flight', () => {
    expect(workflow.concurrency.group).toMatch(/github\.workflow.*github\.ref/);
    expect(workflow.concurrency['cancel-in-progress']).toBe(false);
  });

  it('runs on push to main with only the permissions it needs', () => {
    expect(workflow.on.push.branches).toEqual(['main']);
    expect(workflow.permissions).toEqual({
      contents: 'read',
      'pull-requests': 'write',
      actions: 'write',
    });
  });

  it('checks that main is ahead of develop before it does anything', () => {
    expect(backMergeStep?.run).toContain('compare/develop...main');
    expect(backMergeStep?.run).toContain('.ahead_by');
    expect(backMergeStep?.run).toMatch(/if \[ "\$\{ahead_by\}" -eq 0 \]; then[\s\S]*exit 0/u);
  });

  it('opens a main to develop PR only when none is open', () => {
    expect(backMergeStep?.run).toContain('gh pr list');
    expect(backMergeStep?.run).toContain('--head main --base develop --state open');
    expect(backMergeStep?.run).toMatch(/if \[ "\$\{open_prs\}" -eq 0 \]; then[\s\S]*gh pr create/u);
  });

  it('dispatches ci.yml on main only for a PR it opens, since the push starts it on an open one', () => {
    expect(backMergeStep?.run).toMatch(
      /gh pr create[\s\S]*gh workflow run ci\.yml .*--ref main\n\s*fi\s*$/u,
    );
  });

  it('gives the token to gh through the environment and splices nothing into the script', () => {
    expect(backMergeStep?.env?.GH_TOKEN).toMatch(/^\$\{\{ github\.token \}\}$/u);
    expect(backMergeStep?.run).not.toMatch(/\$\{\{/u);
  });
});
