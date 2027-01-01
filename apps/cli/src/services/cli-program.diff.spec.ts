import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import { fileURLToPath } from 'node:url';

import { createStainlexCore, type IDiffJsonReport } from '@stainlex/core';
import { Ajv } from 'ajv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** The head's config: the `create` method renamed, which removes `accounts.create` from the SDK. */
const renameCreateMethod = (text: string): string =>
  replaceOnce(text, '      create: post /accounts', '      open: post /accounts');

/**
 * Acknowledges every break the rename causes: the four surface changes by `<target>:<symbol>`, and
 * the baseline test that no longer compiles, each with a reason.
 */
const acknowledgeRename = `diagnostics:
  ignored:
    Breaking/SurfaceChanged:
      - { location: 'typescript:Acme.Accounts#create', reason: renamed on purpose }
      - { location: 'typescript:Acme.accounts.create', reason: renamed on purpose }
      - { location: 'typescript:Acme.AccountOpenParams', reason: renamed on purpose }
      - { location: 'typescript:Acme.Accounts.AccountOpenParams', reason: renamed on purpose }
    Breaking/BaselineTestFailed:
      - { reason: renamed on purpose }
`;

/** One CLI run: its exit code and what it printed. */
interface IDiffRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

/**
 * `stainlex diff` through the real pipeline: the CLI program over `createStainlexCore`, run on git
 * repositories made from the acme fixture. Each run builds two SDKs and type-checks them, so the file
 * is a `unit-process` spec.
 */
describe('stainlex diff', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-cli-diff-'));
  let counter = 0;
  let plain: IDiffRun;
  let breaking: IDiffRun;
  let breakingAgain: IDiffRun;
  let acknowledged: IDiffRun;
  let schema: object;
  let plainDirectory: string;

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Runs git in a directory, without the environment a git hook exports.
   *
   * @param directory - where it runs.
   * @param args - the arguments.
   */
  function git(directory: string, args: readonly string[]): void {
    const environment = Object.fromEntries(
      Object.entries(env).filter(([name]) => !name.startsWith('GIT_')),
    );
    const result = spawnSync(
      'git',
      ['-c', 'user.email=a@b.c', '-c', 'user.name=n', '-c', 'core.autocrlf=false', ...args],
      { cwd: directory, env: environment, encoding: 'utf8' },
    );
    if (result.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    }
  }

  /**
   * Makes a repository whose `main` holds the acme fixture, with the head's config edit left in the
   * working tree.
   *
   * @param editConfig - turns the config text into the head's.
   * @returns the repository's directory.
   */
  function prepareRepository(editConfig: (text: string) => string): string {
    counter += 1;
    const directory = join(temporaryRoot, `repository-${String(counter)}`);
    cpSync(fixtureDirectory, directory, { recursive: true });
    git(directory, ['init', '-b', 'main']);
    git(directory, ['add', '-A']);
    git(directory, ['commit', '-m', 'base']);
    const configPath = join(directory, 'stainlex.yml');
    writeFileSync(configPath, editConfig(readFileSync(configPath, 'utf8')));
    return directory;
  }

  /**
   * Runs one command line through the real pipeline.
   *
   * @param directory - where it runs.
   * @param args - the arguments after `stainlex`.
   */
  async function runCli(directory: string, args: readonly string[]): Promise<IDiffRun> {
    const reporter = new CapturingReporter();
    const exitCode = await new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', ...args], directory);
    return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr };
  }

  beforeAll(async () => {
    plainDirectory = prepareRepository(renameCreateMethod);
    plain = await runCli(plainDirectory, ['diff', 'main', '--format', 'json']);
    breaking = await runCli(prepareRepository(renameCreateMethod), [
      'diff',
      'main',
      '--breaking',
      '--format',
      'json',
    ]);
    breakingAgain = await runCli(prepareRepository(renameCreateMethod), [
      'diff',
      'main',
      '--breaking',
      '--format',
      'json',
    ]);
    acknowledged = await runCli(
      prepareRepository((text) => `${renameCreateMethod(text)}${acknowledgeRename}`),
      ['diff', 'main', '--breaking', '--format', 'json'],
    );
    schema = JSON.parse((await runCli(plainDirectory, ['schema', '--result'])).stdout) as object;
  }, 600_000);

  it('is a working command, not a later-phase stub', () => {
    expect(plain.stderr).not.toContain('lands in phase');
    expect(plain.exitCode).toBe(ExitCode.success);
  });

  it('prints JSON that validates against schema --result, with the surface and the model changes', () => {
    const validate = new Ajv({ allErrors: true }).compile(schema);
    const report = JSON.parse(plain.stdout) as IDiffJsonReport;

    expect(validate(report)).toBe(true);
    expect(validate.errors ?? []).toEqual([]);
    expect(report).toMatchObject({ schemaVersion: 8, isFailing: false, base: 'main', head: null });
    expect(report.targets[0]?.changes).toContainEqual({
      kind: 'removed',
      path: 'Acme.accounts.create',
      renamedFrom: null,
      verdict: 'breaking',
    });
    expect(report.modelDiff.removedMethods).toEqual([
      { methodKey: 'accounts.create', configKeyPath: 'resources.accounts.methods.create' },
    ]);
    expect(report.diagnostics).toEqual([]);
    expect(report.baselines).toEqual([]);
  });

  it('names a changed default, which the surface cannot show, and does not fail for it', async () => {
    const directory = prepareRepository((text) =>
      text.replace('client_settings:\n', 'client_settings:\n  default_timeout: PT30S\n'),
    );

    const run = await runCli(directory, ['diff', 'main', '--breaking']);

    expect(run.exitCode, run.stderr).toBe(ExitCode.success);
    expect(run.stdout).toMatch(/^changed default client\.timeoutMs: \d+ to 30000$/mu);
  }, 600_000);

  it('writes nothing to the output path of the working tree', () => {
    expect(existsSync(join(plainDirectory, 'out'))).toBe(false);
  });

  it('--breaking fails on an unacknowledged break, located at its surface symbol', () => {
    const validate = new Ajv({ allErrors: true }).compile(schema);
    const report = JSON.parse(breaking.stdout) as IDiffJsonReport;

    expect(breaking.exitCode).toBe(ExitCode.failed);
    expect(validate(report)).toBe(true);
    expect(report.isFailing).toBe(true);
    expect(report.diagnostics.map(({ code }) => code)).toContain('Breaking/BaselineTestFailed');
    expect(
      report.diagnostics
        .filter(({ code }) => code === 'Breaking/SurfaceChanged')
        .map(({ location }) => location.surface),
    ).toContainEqual({ target: 'typescript', symbol: 'Acme.accounts.create' });
    expect(report.baselines[0]?.checkedFiles).toContain('tests/api-resources/accounts.test.ts');
  });

  it('an acknowledged break does not fail the check and is listed with its reason', () => {
    const report = JSON.parse(acknowledged.stdout) as IDiffJsonReport;

    expect(acknowledged.exitCode).toBe(ExitCode.success);
    expect(report.isFailing).toBe(false);
    expect(report.diagnostics).toEqual([]);
    expect(report.acknowledged.map(({ diagnostic }) => diagnostic.code).sort()).toEqual([
      'Breaking/BaselineTestFailed',
      'Breaking/SurfaceChanged',
      'Breaking/SurfaceChanged',
      'Breaking/SurfaceChanged',
      'Breaking/SurfaceChanged',
    ]);
    expect(report.acknowledged.every(({ reason }) => reason === 'renamed on purpose')).toBe(true);
  });

  it('gives the same bytes from two copies of the repository, naming no scratch directory', () => {
    expect(breaking.stdout).not.toBe('');
    expect(breakingAgain.stdout).toBe(breaking.stdout);
    expect(breaking.stdout).not.toContain('stainlex-diff-');
    expect(breaking.stdout).not.toContain(temporaryRoot.replaceAll('\\', '/'));
    expect(breaking.stdout).not.toContain(JSON.stringify(temporaryRoot).slice(1, -1));
  });
});
