import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  type IChildProcessOutcome,
  type IFileSystem,
  type IProcessRunner,
  type IProjectCheck,
  type IProjectCheckResult,
  type IProjectCommand,
  type IToolchain,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { projectCheckEnvironment } from '../constants/project-check.constant.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import type { ITargetCheckRequest } from '../interfaces/i-target-check-request.js';
import type { ITargetCheckResult } from '../interfaces/i-target-check-result.js';
import type { IToolInvocation } from '../interfaces/i-tool-invocation.js';

/** How much of a command's output is kept: far above any build log. */
const outputLimitChars = 8_000_000;

/** A program that is a Node script, as npm's CLI and a package manager's own entry file are. */
const nodeScriptPattern = /\.[cm]?js$/i;

/**
 * Runs the check of a target that is part of the user's own project (`ITargetWriter.projectCheck`, M20
 * task 1553), and reports what it found.
 */
export class ProjectCheckService {
  /**
   * @param processRunner - the one spawn path.
   * @param toolchain - finds each command's program.
   * @param fileSystem - reads the project's files.
   * @param timeoutMs - how long one command may run.
   */
  constructor(
    private readonly processRunner: IProcessRunner,
    private readonly toolchain: IToolchain,
    private readonly fileSystem: IFileSystem,
    private readonly timeoutMs: number,
  ) {}

  /**
   * Checks one target in its output path.
   *
   * @param request - the target, its path and the run's options.
   * @param projectCheck - the target's check.
   * @param collector - receives the findings, or a `Toolchain/NotFound` Warning for a missing program.
   * @returns `failed` when the check found an Error, `notChecked` when it could not run or is skipped.
   * @remarks
   * It is skipped for a target built into a scratch folder, as under `--integrate` and `diff`: that folder
   * holds stainlex's files and not the user's, and what an install leaves there would be committed.
   */
  async check(
    request: ITargetCheckRequest,
    projectCheck: IProjectCheck,
    collector: DiagnosticCollector,
  ): Promise<ITargetCheckResult> {
    const { target } = request.selectedTarget.writer;
    if (request.isProjectCheckSkipped === true) {
      return this.toNotChecked('only a plain `stainlex build` checks it');
    }
    const result = await this.runOrReport(request, projectCheck, collector);
    for (const finding of result.findings) {
      const location = { spec: null, config: null, surface: null };
      collector.add({ ...finding, location, target });
    }
    if (result.uncheckedReason !== null) {
      return this.toNotChecked(result.uncheckedReason);
    }
    const isFailed = result.findings.some(({ severity }) => severity === DiagnosticSeverity.error);
    return {
      outcome: isFailed ? TargetCheckOutcome.failed : TargetCheckOutcome.passed,
      uncheckedReason: null,
    };
  }

  private toNotChecked(uncheckedReason: string): ITargetCheckResult {
    return { outcome: TargetCheckOutcome.notChecked, uncheckedReason };
  }

  /** Runs the check; a missing program becomes a Warning, and the target is not checked. */
  private async runOrReport(
    { selectedTarget, sdkPath, isOffline, isTestStepSkipped }: ITargetCheckRequest,
    projectCheck: IProjectCheck,
    collector: DiagnosticCollector,
  ): Promise<IProjectCheckResult> {
    try {
      return await projectCheck.check({
        projectPath: sdkPath,
        isOffline,
        isTestStepSkipped,
        fileSystem: this.fileSystem,
        run: (command) => this.run(sdkPath, command),
        findToolchain: (kind) => this.findToolchain(kind),
      });
    } catch (error) {
      if (!(error instanceof ToolchainNotFoundException)) {
        throw error;
      }
      const { target } = selectedTarget.writer;
      collector.add({
        code: error.diagnosticCode,
        severity: DiagnosticSeverity.warning,
        message: `The ${target} target was written but not checked: ${error.message}`,
        location: { spec: null, config: null, surface: null },
        target,
        fix: null,
      });
      return { findings: [], uncheckedReason: `${error.toolchain.tool} was not found` };
    }
  }

  private run(
    projectPath: string,
    { toolchain, args, environment }: IProjectCommand,
  ): Promise<IChildProcessOutcome> {
    return this.processRunner.run({
      ...this.resolveInvocation(toolchain, args),
      cwd: projectPath,
      environment: { ...projectCheckEnvironment, ...environment },
      timeoutMs: this.timeoutMs,
      outputLimitChars,
      isEnvironmentIsolated: false,
    });
  }

  /** Works out what to start: Node with the script for a Node script, else the program itself. */
  private resolveInvocation(kind: ToolchainKind, args: readonly string[]): IToolInvocation {
    const program = this.toolchain.resolve(kind);
    return nodeScriptPattern.test(program)
      ? { command: this.toolchain.resolve(ToolchainKind.nodePackage), args: [program, ...args] }
      : { command: program, args };
  }

  private findToolchain(kind: ToolchainKind): string | null {
    try {
      return this.toolchain.resolve(kind);
    } catch (error) {
      if (error instanceof ToolchainNotFoundException) {
        return null;
      }
      throw error;
    }
  }
}
