import { existsSync, readFileSync } from 'node:fs';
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
  it('runs exactly on PRs into main and develop, by hand and from windows.yml, never on a push', () => {
    expect(Object.keys(ci.on)).toEqual(['pull_request', 'workflow_dispatch', 'workflow_call']);
    expect(ci.on.pull_request).toEqual({ branches: ['main', 'develop'] });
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

describe('windows.yml', () => {
  const windows = parse(
    readFileSync(join(repositoryRoot, '.github/workflows/windows.yml'), 'utf8'),
  ) as IWorkflowTriggers;

  it('never runs on a PR, and runs on release branches', () => {
    expect(windows.on).not.toHaveProperty('pull_request');
    expect(windows.on.push?.branches).toContain('release/**');
  });

  it('runs the jobs of ci.yml on Windows, not a list of its own', () => {
    expect(windows.jobs.pipeline).toMatchObject({
      uses: './.github/workflows/ci.yml',
      with: { runner: 'windows-latest' },
    });
  });

  it('runs every check of ci.yml on the runner it names', () => {
    for (const id of ['precheck', 'lint', 'typecheck', 'build-and-unit', 'e2e', 'parity']) {
      expect(ci.jobs[id]).toHaveProperty(
        'runs-on',
        expect.stringContaining("inputs.runner || 'ubuntu-latest'"),
      );
    }
  });
});

describe('nightly.yml', () => {
  const nightly = parse(
    readFileSync(join(repositoryRoot, '.github/workflows/nightly.yml'), 'utf8'),
  ) as IWorkflowTriggers;

  it('runs every night on develop, and by hand, never on a PR or a push', () => {
    expect(Object.keys(nightly.on)).toEqual(['schedule', 'workflow_dispatch']);
    expect(nightly.jobs['status-restore']?.steps?.[0]?.with.ref).toContain(
      "github.event_name == 'schedule' && 'develop' || github.ref",
    );
  });

  it('runs specs that exist', () => {
    const command = nightly.jobs['status-restore']?.steps?.at(-1)?.run ?? '';
    const specs = command.split(' ').filter((word) => word.endsWith('.spec.ts'));
    expect(specs).toHaveLength(2);
    for (const spec of specs) expect(existsSync(join(repositoryRoot, spec)), spec).toBe(true);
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
