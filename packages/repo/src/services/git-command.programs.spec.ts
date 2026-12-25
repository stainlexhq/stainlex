import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GitCommandService } from './git-command.service.js';
import {
  createRepository,
  git,
  gitExecutable,
  RecordingProcessRunner,
} from './git-fixture.spec-support.js';

/** The recording runner, for a run that may not use the network. */
class OfflineRunner extends RecordingProcessRunner {
  readonly isOffline = true;
}

/** The programs a repository's own config names (M11 lane C, finding FR-1). */
describe('GitCommandService and the programs a repository configures', () => {
  let root: string;
  let repository: string;
  let log: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-git-programs-'));
    repository = createRepository(root, 'repository', 'main', [['f.txt', 'one\n']]);
    log = join(root, 'programs.log').replaceAll('\\', '/');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function record(name: string): string {
    return `echo ${name} >> '${log}'`;
  }

  function readPrograms(): string[] {
    return existsSync(log) ? readFileSync(log, 'utf8').trim().split(/\s+/u) : [];
  }

  it.each([
    ['diff', 'HEAD'],
    ['log', '-p', '-1'],
  ])('runs no external diff and no textconv for %s', async (...gitArguments) => {
    git(repository, ['config', 'diff.external', `${record('external')};:`]);
    git(repository, ['config', 'diff.recorded.textconv', `${record('textconv')};cat`]);
    writeFileSync(join(repository, '.git', 'info', 'attributes'), '*.txt diff=recorded\n');
    writeFileSync(join(repository, 'f.txt'), 'two\n');

    const outcome = await new GitCommandService(new RecordingProcessRunner(), gitExecutable).runGit(
      repository,
      gitArguments,
      {},
    );

    expect(outcome.stdout).toContain('+++ b/f.txt');
    expect(readPrograms()).toEqual([]);
  });

  it('keeps the hooks of a commit the user asked for', async () => {
    writeFileSync(
      join(repository, '.git', 'hooks', 'pre-commit'),
      `#!/bin/sh\n${record('pre-commit')}\n`,
      { mode: 0o755 },
    );

    await new GitCommandService(new RecordingProcessRunner(), gitExecutable).runSucceeding(
      repository,
      ['commit', '--quiet', '--allow-empty', '--message=second'],
      {},
    );

    expect(readPrograms()).toEqual(['pre-commit']);
  });

  it('turns off a filter offline whatever its name holds, and keeps the command its own settings', async () => {
    const name = 'a=b.c';
    git(repository, ['config', `filter.${name}.clean`, `${record('clean')};cat`]);
    // Git prefers `process` to `clean` and `smudge`, and Git LFS sets all three.
    git(repository, ['config', `filter.${name}.process`, record('process')]);
    git(repository, ['config', `filter.${name}.required`, 'true']);
    writeFileSync(join(repository, '.git', 'info', 'attributes'), '*.txt filter=a=b.c\n');
    writeFileSync(join(repository, 'f.txt'), 'two\n');
    const runner = new OfflineRunner();

    const outcome = await new GitCommandService(runner, gitExecutable).runGit(
      repository,
      ['diff', 'HEAD'],
      {
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'core.quotePath',
        GIT_CONFIG_VALUE_0: 'false',
      },
    );

    expect(outcome.stdout).toContain('+two');
    expect(readPrograms()).toEqual([]);
    expect(runner.requests.at(-1)?.environment).toMatchObject({
      GIT_CONFIG_COUNT: '5',
      GIT_CONFIG_KEY_0: 'core.quotePath',
      GIT_CONFIG_KEY_1: `filter.${name}.clean`,
      GIT_CONFIG_VALUE_1: '',
      GIT_CONFIG_KEY_3: `filter.${name}.process`,
      GIT_CONFIG_VALUE_3: '',
      GIT_CONFIG_KEY_4: `filter.${name}.required`,
      GIT_CONFIG_VALUE_4: 'false',
    });
  });

  it.each([
    ['mv', ['mv', '-f', '--', 'f.txt', 'g.txt']],
    ['rm', ['rm', '-f', '--', 'f.txt']],
  ])('starts no hook and no fsmonitor for %s, which only an import runs', async (_name, args) => {
    const hook = join(repository, '.git', 'hooks', 'post-index-change');
    writeFileSync(hook, `#!/bin/sh\n${record('post-index-change')}\n`, { mode: 0o755 });
    git(repository, ['config', 'core.fsmonitor', `${record('fsmonitor')};:`]);
    git(repository, ['update-index', '--refresh']);
    // Git itself starts them, so an empty log below means they were stopped.
    expect(readPrograms()).toContain('fsmonitor');
    rmSync(log);

    await new GitCommandService(new RecordingProcessRunner(), gitExecutable).runSucceeding(
      repository,
      args,
      {},
    );

    expect(readPrograms()).toEqual([]);
  });

  it('leaves a filter on when the offline command writes', async () => {
    git(repository, ['config', 'filter.recorded.clean', `${record('clean')};cat`]);
    writeFileSync(join(repository, '.git', 'info', 'attributes'), '*.txt filter=recorded\n');
    writeFileSync(join(repository, 'f.txt'), 'two\n');

    await new GitCommandService(new OfflineRunner(), gitExecutable).runSucceeding(
      repository,
      ['add', '--all'],
      {},
    );

    expect(readPrograms()).toContain('clean');
  });
});
