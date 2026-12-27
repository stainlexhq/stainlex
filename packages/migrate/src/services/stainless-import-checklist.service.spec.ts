import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { GitRepositoryService } from '@stainlex/repo';
import { afterAll, describe, expect, it } from 'vitest';

import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';
import { StainlessImportChecklistService } from './stainless-import-checklist.service.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-import-checklist-'));
const service = new StainlessImportChecklistService(
  new GitRepositoryService(new SpawnProcessRunner(), gitExecutable),
);

afterAll(() => {
  rmSync(scratchDirectory, { recursive: true, force: true });
});

describe('StainlessImportChecklistService', () => {
  it('leaves out a file the import retires when the directory is a link, though git names its real path', async () => {
    const repository = join(scratchDirectory, 'repository');
    mkdirSync(join(repository, 'sdk'), { recursive: true });
    writeFileSync(join(repository, 'sdk', 'workspace.json'), '{"config": "stainless.yml"}\n');
    writeFileSync(join(repository, 'README.md'), 'Edit stainless.yml.\n');
    for (const gitArguments of [
      ['init', '--quiet'],
      ['add', '--all'],
    ]) {
      expect(spawnSync(gitExecutable, gitArguments, { cwd: repository }).status).toBe(0);
    }
    const link = join(scratchDirectory, 'link');
    symlinkSync(repository, link, 'junction');
    const startDirectory = join(link, 'sdk');

    const checklist = await service.buildChecklist({
      startDirectory,
      retiredPaths: [join(startDirectory, 'workspace.json')],
      unnamedConfigPaths: [],
    });

    const locations = checklist.map(({ location }) => location);
    expect(locations).toContain('README.md:1');
    expect(locations).not.toContain('sdk/workspace.json:1');
  });
});
