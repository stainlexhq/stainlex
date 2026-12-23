import type { IBuildRequest, IInitOutcome, IInitRequest, IStainlexCore } from '@stainlex/core';
import { describe, expect, it } from 'vitest';

import { laterPhaseCommands } from '../constants/later-phase-commands.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** What the fake pipeline answers `init` with: a first config and its workspace file. */
const passingInitOutcome: IInitOutcome = {
  diagnostics: [],
  writtenTargets: [],
  failedTargets: [],
  error: null,
  isFailing: false,
  configPath: 'stainlex.yml',
  workspaceFilePath: '.stainless/workspace.json',
  diff: null,
};

/** What `runCli` returns: the exit code, what was printed and the requests `init` received. */
interface IInitCliRun {
  exitCode: ExitCode;
  reporter: CapturingReporter;
  requests: IInitRequest[];
}

/** Runs one command line against a fake pipeline whose `init` answers with `outcome`. */
async function runCli(
  args: readonly string[],
  outcome: IInitOutcome = passingInitOutcome,
): Promise<IInitCliRun> {
  const requests: IInitRequest[] = [];
  const stainlexCore: IStainlexCore = {
    version: '9.9.9',
    build: () => Promise.reject(new Error('unexpected build')),
    lint: () => Promise.reject(new Error('unexpected lint')),
    transformSpec: () => Promise.reject(new Error('unexpected transformSpec')),
    configSchema: {},
    stop: () => Promise.resolve(),
    kill: () => undefined,
    ...uncalledWorkspaceWatchAndConformanceMethods,
    init: (request) => {
      requests.push(request);
      return Promise.resolve(outcome);
    },
  };
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    () => stainlexCore,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', 'stainlex', ...args], '/work');
  return { exitCode, reporter, requests };
}

describe('stainlex init', () => {
  it('no longer lists init as a later-phase command', async () => {
    const { exitCode, reporter, requests } = await runCli([
      'init',
      '--org',
      'acme',
      '--spec',
      's.yml',
    ]);

    expect(laterPhaseCommands.map(({ name }) => name)).not.toContain('init');
    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([expect.objectContaining({ org: 'acme', specOverrides: ['s.yml'] })]);
    expect(reporter.stdout).toContain('Wrote stainlex.yml\nWrote .stainless/workspace.json\n');
  });

  it('passes each --target to init, and none by default', async () => {
    const chosen = await runCli(['init', '--target', 'python', '--target', 'go']);
    const unchosen = await runCli(['init']);

    expect(chosen.requests[0]?.targets).toEqual(['python', 'go']);
    expect(unchosen.requests[0]?.targets).toEqual([]);
  });

  it('prints the diff after the files it wrote', async () => {
    const { reporter } = await runCli(['init'], {
      ...passingInitOutcome,
      configPath: 'stainlex.init.yml',
      workspaceFilePath: null,
      diff: '--- stainless.yml\n+++ stainlex.init.yml\n+ edition: 2026-05-06',
    });

    expect(reporter.stdout).toContain(
      'Wrote stainlex.init.yml\n--- stainless.yml\n+++ stainlex.init.yml\n+ edition: 2026-05-06\n',
    );
  });

  it('exits 2 and calls nothing when --config is given, because init writes a config', async () => {
    const { exitCode, requests } = await runCli(['init', '--config', 'mine.yml']);

    expect(exitCode).toBe(ExitCode.usage);
    expect(requests).toEqual([]);
  });

  it('passes the request on as a build request does', async () => {
    const { requests } = await runCli(['--fail-on', 'warning', 'init']);

    const [request] = requests;
    const expected: Partial<IBuildRequest> = {
      startDirectory: '/work',
      specOverrides: [],
      allowRemoteRefs: false,
      isVerbose: false,
      isTestStepSkipped: false,
    };
    expect(request).toMatchObject({ ...expected, org: null, failOn: 'warning' });
  });
});
