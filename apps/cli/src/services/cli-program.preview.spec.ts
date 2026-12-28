import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import { fileURLToPath } from 'node:url';

import { createStainlexCore } from '@stainlex/core';
import { Ajv } from 'ajv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { IPreviewJsonReport } from '../interfaces/i-preview-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** The working tree's config: the `create` method renamed, which removes `accounts.create` from the SDK. */
const renameCreateMethod = (text: string): string =>
  replaceOnce(text, '      create: post /accounts', '      open: post /accounts');

/** One CLI run: its exit code and what it printed. */
interface IPreviewRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

/**
 * `stainlex preview` through the real pipeline: the CLI program over `createStainlexCore`, run on a
 * git repository made from the acme fixture, on a branch cut from `main` with the config edit left in
 * the working tree. Each run builds two SDKs and type-checks them, so the file is a `unit-process`
 * spec.
 */
describe('stainlex preview', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-cli-preview-'));
  const repositoryDirectory = join(temporaryRoot, 'repository');
  let mainCommit = '';
  let mergeBaseRun: IPreviewRun;
  let namedBaseRun: IPreviewRun;
  let schema: object;

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Runs git in the repository, without the environment a git hook exports.
   *
   * @param args - the arguments.
   * @returns what git printed.
   */
  function git(args: readonly string[]): string {
    const environment = Object.fromEntries(
      Object.entries(env).filter(([name]) => !name.startsWith('GIT_')),
    );
    const result = spawnSync(
      'git',
      ['-c', 'user.email=a@b.c', '-c', 'user.name=n', '-c', 'core.autocrlf=false', ...args],
      { cwd: repositoryDirectory, env: environment, encoding: 'utf8' },
    );
    if (result.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    }
    return result.stdout.trim();
  }

  /**
   * Runs one command line through the real pipeline.
   *
   * @param args - the arguments after `stainlex`.
   */
  async function runCli(args: readonly string[]): Promise<IPreviewRun> {
    const reporter = new CapturingReporter();
    const exitCode = await new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', ...args], repositoryDirectory);
    return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr };
  }

  beforeAll(async () => {
    cpSync(fixtureDirectory, repositoryDirectory, { recursive: true });
    git(['init', '-b', 'main']);
    git(['add', '-A']);
    git(['commit', '-m', 'base']);
    mainCommit = git(['rev-parse', 'HEAD']);
    git(['update-ref', 'refs/remotes/origin/main', mainCommit]);
    git(['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main']);
    git(['switch', '-c', 'feature']);
    const configPath = join(repositoryDirectory, 'stainlex.yml');
    writeFileSync(configPath, renameCreateMethod(readFileSync(configPath, 'utf8')));
    mergeBaseRun = await runCli(['preview', '--format', 'json']);
    namedBaseRun = await runCli(['preview', '--base', 'main', '--fail-on', 'never']);
    schema = JSON.parse((await runCli(['schema', '--result'])).stdout) as object;
  }, 600_000);

  it('is a working command, not a later-phase stub', () => {
    expect(mergeBaseRun.stderr).not.toContain('lands in phase');
    expect(namedBaseRun.stderr).not.toContain('lands in phase');
  });

  it('defaults the base to the merge base of HEAD and origin/HEAD, and prints JSON that validates against schema --result', () => {
    const validate = new Ajv({ allErrors: true }).compile(schema);
    const report = JSON.parse(mergeBaseRun.stdout) as IPreviewJsonReport;

    expect(validate(report)).toBe(true);
    expect(validate.errors ?? []).toEqual([]);
    expect(report.base).toBe(mainCommit);
    expect(report.breaking.base).toBe(mainCommit);
    expect(report.diagnostics).toEqual({ introduced: [], fixed: [] });
    expect(report.breaking.targets[0]?.changes).toContainEqual({
      kind: 'removed',
      path: 'Acme.accounts.create',
      renamedFrom: null,
      verdict: 'breaking',
    });
  });

  it('honours the global --fail-on: an unacknowledged break fails by default and passes under never', () => {
    expect(mergeBaseRun.exitCode).toBe(ExitCode.failed);
    expect((JSON.parse(mergeBaseRun.stdout) as IPreviewJsonReport).isFailing).toBe(true);
    expect(namedBaseRun.exitCode).toBe(ExitCode.success);
  });

  it('prints the delta and the diff under pretty', () => {
    expect(namedBaseRun.stdout).toContain(`Previewing the working tree against main.`);
    expect(namedBaseRun.stdout).toContain('Diagnostics introduced (0):');
    expect(namedBaseRun.stdout).toContain('Diagnostics fixed (0):');
    expect(namedBaseRun.stdout).toContain('breaking removed typescript:Acme.accounts.create');
    expect(namedBaseRun.stdout).toContain('the run succeeded.');
  });
});
