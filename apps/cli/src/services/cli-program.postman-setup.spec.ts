import type { IStainlexCore } from '@stainlex/core';
import {
  type IPostmanConverterSetupListener,
  type IPostmanConverterSetupOutcome,
  PostmanConverterSetupFailedException,
} from '@stainlex/postman';
import { describe, expect, it } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** One `stainlex postman setup` command line: its exit code and what it printed. */
interface IPostmanSetupCliRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

/** A function standing in for `IPostmanModule.setUpConverter`. */
type SetUpConverter = (
  listener: IPostmanConverterSetupListener,
) => Promise<IPostmanConverterSetupOutcome>;

const registryUrl = 'https://registry.npmjs.org/';
const installedOutcome: IPostmanConverterSetupOutcome = {
  converterDirectory: '/cache/postman-converter/6.4.6',
  registryUrl,
  isAlreadySetUp: false,
};

/**
 * Runs `stainlex postman setup` against a core whose every method but `postman.setUpConverter` fails if called.
 *
 * @param args - the global flags, before `postman setup`.
 * @param setUpConverter - the setup.
 */
async function runSetup(
  args: readonly string[],
  setUpConverter: SetUpConverter,
): Promise<IPostmanSetupCliRun> {
  const failUncalled = (): never => {
    throw new Error('unexpected');
  };
  const stainlexCore: IStainlexCore = {
    ...uncalledWorkspaceWatchAndConformanceMethods,
    version: '9.9.9',
    build: failUncalled,
    lint: failUncalled,
    transformSpec: failUncalled,
    configSchema: {},
    stop: () => Promise.resolve(),
    kill: () => undefined,
    postman: { ...uncalledWorkspaceWatchAndConformanceMethods.postman, setUpConverter },
  };
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    () => stainlexCore,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', 'stainlex', ...args, 'postman', 'setup'], '/work');
  return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr };
}

/** A setup that announces the registry, then answers the installed outcome. */
const installing: SetUpConverter = (listener) => {
  listener.onFetch(registryUrl);
  return Promise.resolve(installedOutcome);
};

describe('stainlex postman setup (F49, task 1418)', () => {
  it('prints the registry before installing, then the directory', async () => {
    const { exitCode, stdout } = await runSetup([], installing);

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toBe(
      `fetching from ${registryUrl}\nPostman converter: ${installedOutcome.converterDirectory}\n`,
    );
  });

  it('prints one JSON document, the registry on stderr', async () => {
    const { exitCode, stdout, stderr } = await runSetup(['--format', 'json'], installing);

    expect(exitCode).toBe(ExitCode.success);
    expect(JSON.parse(stdout)).toEqual(installedOutcome);
    expect(stderr).toBe(`fetching from ${registryUrl}\n`);
  });

  it('says when it was already set up', async () => {
    const { stdout } = await runSetup([], () =>
      Promise.resolve({ ...installedOutcome, registryUrl: null, isAlreadySetUp: true }),
    );

    expect(stdout).toBe(`already set up at ${installedOutcome.converterDirectory}\n`);
  });

  it('exits 1 and prints the refusal', async () => {
    const { exitCode, stdout, stderr } = await runSetup([], () =>
      Promise.reject(new PostmanConverterSetupFailedException('npm ci exited with 1: EINTEGRITY')),
    );

    expect(exitCode).toBe(ExitCode.failed);
    expect(`${stdout}${stderr}`).toContain(
      'The Postman converter was not set up: npm ci exited with 1: EINTEGRITY',
    );
  });
});
