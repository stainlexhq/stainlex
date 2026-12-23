import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import type { IWorkflowTriggers } from './interfaces/ci-workflow.interface.ts';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const ci = parse(
  readFileSync(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8'),
) as IWorkflowTriggers;

describe('ci.yml triggers (the branch model, D141)', () => {
  it('runs exactly on PRs into main and develop and by hand, never on a push', () => {
    expect(ci.on).toEqual({
      pull_request: { branches: ['main', 'develop'] },
      workflow_dispatch: null,
    });
  });

  it('cancels an older run on the same branch, whatever started it, and keeps the one `CI` aggregate job', () => {
    expect(ci.concurrency['cancel-in-progress']).toBe(true);
    expect(ci.concurrency.group).toContain('github.head_ref || github.ref_name');
    expect(ci.jobs.ci?.name).toBe('CI');
  });

  it('skips the expensive stages on a release-only change, and the `CI` job waits for the change scope', () => {
    const releaseOnlyGate = "needs.changes.outputs.release-only != 'true'";
    for (const id of ['build-and-unit', 'parity', 'runtime-matrix']) {
      expect(ci.jobs[id]?.needs).toContain('changes');
      expect(ci.jobs[id]?.if).toBe(releaseOnlyGate);
    }
    // e2e and determinism need build-and-unit, so they are skipped with it.
    expect(ci.jobs.e2e?.needs).toBe('build-and-unit');
    expect(ci.jobs.determinism?.needs).toBe('build-and-unit');
    expect(ci.jobs.ci?.needs).toContain('changes');
  });
});

describe('cancel-closed-pr.yml', () => {
  const cancel = parse(
    readFileSync(join(repositoryRoot, '.github/workflows/cancel-closed-pr.yml'), 'utf8'),
  ) as IWorkflowTriggers;

  it('runs only when a PR closes, may cancel runs, and skips a fork, main and develop', () => {
    expect(cancel.on).toEqual({ pull_request: { types: ['closed'] } });
    expect(cancel.permissions).toEqual({ actions: 'write' });
    expect(cancel.jobs.cancel?.if).toBe(
      "github.event.pull_request.head.repo.full_name == github.repository && github.head_ref != 'main' && github.head_ref != 'develop'",
    );
  });

  it('cancels only CI runs', () => {
    expect(cancel.jobs.cancel?.steps?.[0]?.run).toContain('--workflow ci.yml');
  });

  it('never cancels its own run', () => {
    expect(cancel.jobs.cancel?.steps?.[0]?.run).toMatch(/"\$\{run\}" != "\$\{GITHUB_RUN_ID\}"/);
  });
});
