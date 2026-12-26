import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import {
  type IChildProcessOutcome,
  type IChildProcessRequest,
  type IProjectCheck,
  NodeFileSystem,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { beforeEach, describe, expect, it } from 'vitest';

import { externalToolchains } from '../constants/external-toolchains.constant.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import type { ITargetCheckRequest } from '../interfaces/i-target-check-request.js';
import { ProjectCheckService } from './project-check.service.js';

const request = {
  selectedTarget: { writer: { target: 'docs' } },
  sdkPath: 'C:/my sites/docs',
  isOffline: false,
  isTestStepSkipped: false,
} as ITargetCheckRequest;

/** The check of a target that is part of the user's project (M20 task 1553). */
describe('ProjectCheckService', () => {
  let started: IChildProcessRequest[] = [];
  let collector = new DiagnosticCollector(diagnosticCatalogue);

  beforeEach(() => {
    started = [];
    collector = new DiagnosticCollector(diagnosticCatalogue);
  });

  function createService(resolve: (kind: ToolchainKind) => string): ProjectCheckService {
    const processRunner = {
      run: (childRequest: IChildProcessRequest): Promise<IChildProcessOutcome> => {
        started.push(childRequest);
        return Promise.resolve({
          exitCode: 0,
          signal: null,
          timedOut: false,
          spawnError: null,
          stdout: '',
          stderr: '',
          output: '',
          outputHead: '',
          outputChars: 0,
          isOutputCut: false,
        });
      },
    };
    return new ProjectCheckService({
      processRunner,
      toolchain: { resolve },
      fileSystem: new NodeFileSystem(),
      clock: { now: () => new Date(0) },
      timeoutMs: 1_000,
    });
  }

  /** A check that runs one pnpm command. */
  const installing: IProjectCheck = {
    check: async (context) => {
      await context.run({
        toolchain: ToolchainKind.pnpm,
        args: ['install'],
        environment: { A: '1' },
      });
      return { findings: [], uncheckedReason: null };
    },
  };

  it('starts a package manager that is a Node script with Node, and any other by itself', async () => {
    const programs = ['C:/node js/pnpm.cjs', '/usr/bin/pnpm'];
    for (const program of programs) {
      const service = createService((kind) =>
        kind === ToolchainKind.nodePackage ? 'C:/node js/node.exe' : program,
      );
      expect(await service.check(request, installing, collector)).toEqual({
        outcome: TargetCheckOutcome.passed,
        uncheckedReason: null,
      });
    }

    expect(started.map(({ command, args }) => [command, ...args])).toEqual([
      ['C:/node js/node.exe', 'C:/node js/pnpm.cjs', 'install'],
      ['/usr/bin/pnpm', 'install'],
    ]);
    expect(started[0]).toMatchObject({
      cwd: 'C:/my sites/docs',
      environment: { A: '1', NO_COLOR: '1' },
    });
  });

  it('skips the check with Toolchain/NotFound when node is absent', async () => {
    const service = createService(() => {
      throw new ToolchainNotFoundException({ ...externalToolchains.npm, tool: 'Node' });
    });

    expect(await service.check(request, installing, collector)).toEqual({
      outcome: TargetCheckOutcome.notChecked,
      uncheckedReason: 'Node was not found',
    });
    expect(collector.list()).toEqual([
      expect.objectContaining({
        code: 'Toolchain/NotFound',
        severity: DiagnosticSeverity.warning,
        target: 'docs',
      }),
    ]);
  });

  it('passes on what the check looked at', async () => {
    const service = createService(() => 'node');
    const checkedSummary = 'the site was built and checked';
    const check: IProjectCheck = {
      check: () => Promise.resolve({ findings: [], uncheckedReason: null, checkedSummary }),
    };

    expect(await service.check(request, check, collector)).toMatchObject({ checkedSummary });
  });

  it('fails the target on an Error, and only on an Error', async () => {
    const service = createService(() => 'node');
    const finding = { code: 'Docs/ScaffoldKept', message: 'm', fix: null };
    const checkWith = (severity: DiagnosticSeverity): IProjectCheck => ({
      check: () =>
        Promise.resolve({
          findings: [
            severity === DiagnosticSeverity.error
              ? { ...finding, code: 'Docs/SiteBuildFailed', severity }
              : { ...finding, severity },
          ],
          uncheckedReason: null,
        }),
    });

    const noted = await service.check(request, checkWith(DiagnosticSeverity.note), collector);
    const failed = await service.check(request, checkWith(DiagnosticSeverity.error), collector);

    expect([noted.outcome, failed.outcome]).toEqual([
      TargetCheckOutcome.passed,
      TargetCheckOutcome.failed,
    ]);
    expect(collector.list().map(({ target }) => target)).toEqual(['docs', 'docs']);
  });

  it('runs nothing for a build that skips it, as in a scratch folder', async () => {
    const service = createService(() => 'node');

    const result = await service.check(
      { ...request, isProjectCheckSkipped: true },
      installing,
      collector,
    );

    expect(result).toEqual({
      outcome: TargetCheckOutcome.notChecked,
      uncheckedReason: 'only a plain `stainlex build` checks it',
    });
    expect(started).toEqual([]);
  });
});
