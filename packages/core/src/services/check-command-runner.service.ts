import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { DiagnosticSeverity, type DiagnosticCollector } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';
import {
  type IChildProcessOutcome,
  type IToolchain,
  type ITargetCheckCommand,
  type IToolCommand,
  type TargetWriterRegistryService,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { toToolEnvironment } from '../constants/tool-environment.constant.js';
import { CheckCommandUnavailableException } from '../exceptions/check-command-unavailable.exception.js';
import { MissingTargetWriterException } from '../exceptions/missing-target-writer.exception.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import type { ICheckCommandOutcome } from '../interfaces/i-check-command-outcome.js';
import type { ICheckEnvironment } from '../interfaces/i-check-environment.js';
import type { ICheckCommandRequest } from '../interfaces/i-check-command-request.js';
import type { ICheckStepRequest } from '../interfaces/i-check-step-request.js';
import type { IFullCheckCommandOutcome } from '../interfaces/i-full-check-command-outcome.js';
import type { IToolInvocation } from '../interfaces/i-tool-invocation.js';
import { toCheckStepDiagnostic } from './check-step-diagnostic.function.js';
import type { ChildProcessService } from './child-process.service.js';
import { fillCheckPaths } from './fill-check-paths.function.js';
import { listSdkCheckCommands } from './list-sdk-check-commands.function.js';

/**
 * How much of a failing command's output is kept at each end: the diagnostic holds the first and the
 * last `outputEndChars` characters, so a tool that lists errors in order keeps its first errors and
 * its summary.
 */
const outputEndChars = 2000;

/**
 * How much of a command's output `runCommand` captures at each end: far above any type check's
 * report, so a caller reads the files it names from all of it. Only the excerpt is cut to
 * `outputEndChars`, for display.
 */
const fullOutputLimitChars = 8_000_000;

/** A line break as Windows, old Mac or POSIX tools write it. */
const lineBreakPattern = /\r\n?/g;

/**
 * Asks every check command for plain text. Tools that colour their output (Jest, through chalk)
 * would otherwise put ANSI escape codes into the diagnostic message.
 */
const plainOutputEnvironment: Readonly<Record<string, string>> = {
  NO_COLOR: '1',
  FORCE_COLOR: '0',
};

/**
 * Runs a target's lint and test commands against its generated output, and turns a failure into a
 * diagnostic (F35).
 *
 * @remarks
 * Each command names its toolchain. A `nodePackage` command is a package bin specifier such as
 * `typescript/bin/tsc`, resolved from stainlex's own installation and run with Node; any other
 * kind runs the executable the `IToolchain` resolves, with the command's arguments as they are. A
 * command is never run through a shell, so the same code runs on Windows and Linux and paths may contain spaces. The
 * working directory is the request's, and the environment is stainlex's own, then the command's own
 * `env`, then the request's variables, with colour turned off.
 *
 * A command that runs past the time limit is killed with every process it started and reported as
 * its step's failure, so a hung test runner cannot hang `stainlex build`.
 */
export class CheckCommandRunnerService {
  private readonly nodeRequire = createRequire(import.meta.url);

  /**
   * @param targetWriterRegistryService - finds the target writer that declares the commands.
   * @param childProcessService - runs each command within the time limit.
   * @param toolchain - resolves the executable of each command's toolchain.
   * @param timeoutMs - how long one command may run.
   */
  constructor(
    private readonly targetWriterRegistryService: TargetWriterRegistryService,
    private readonly childProcessService: ChildProcessService,
    private readonly toolchain: IToolchain,
    private readonly timeoutMs: number,
  ) {}

  /**
   * Runs one verification step of one target.
   *
   * @param request - the target, its SDK model, the step, the working directory and the extra environment
   *   variables.
   * @param collector - receives a `LinterCommandError` or `TestCommandError` when the step fails.
   * @returns `true` when the step passed or the target declares no command for it, `false` when it
   *   failed.
   * @throws MissingTargetWriterException when no writer is registered for the target, an internal
   *   fault (exit `3`).
   * @throws CheckCommandUnavailableException when the command's package is not installed with
   *   stainlex (exit `1`, ruling F-1).
   * @remarks
   * - A toolchain that is not installed (`ToolchainNotFoundException`) is reported as a
   *   `Toolchain/NotFound` diagnostic and the step fails, never a raw `ENOENT`.
   * - A Go step an offline run cannot do because the module cache is cold is a
   *   `Toolchain/EnvironmentUnavailable` Error, as a cold Python environment is, never a failure of the SDK.
   */
  async run(request: ICheckStepRequest, collector: DiagnosticCollector): Promise<boolean> {
    const { target, step } = request;
    const writer = this.targetWriterRegistryService.find(target);
    if (writer === null) {
      throw new MissingTargetWriterException(target);
    }
    for (const checkCommand of listSdkCheckCommands(writer, request.model, step)) {
      if (!(await this.runStepCommand(request, checkCommand, collector))) {
        return false;
      }
    }
    return true;
  }

  /**
   * Raises one `Toolchain/NotFound` Warning for a target whose declared commands need a toolchain
   * that is not on the machine, so its checks are not run and its SDK is still written (H-17 (a)).
   *
   * @param target - the target whose commands are looked at.
   * @param model - the SDK model its output was written from.
   * @param collector - receives the Warning.
   * @param providedToolchains - the toolchains the target's check environment provides, which are
   *   not looked for (M18 task 1350); none for a target with no environment.
   * @returns why the target's checks are not run, such as `Go was not found`, or `null` when every
   *   toolchain is found.
   * @throws MissingTargetWriterException when no writer is registered for the target.
   */
  reportMissingToolchain(
    target: string,
    model: ISdkModel,
    collector: DiagnosticCollector,
    providedToolchains: readonly ToolchainKind[],
  ): string | null {
    const writer = this.targetWriterRegistryService.find(target);
    if (writer === null) {
      throw new MissingTargetWriterException(target);
    }
    const toolchains = writer
      .resolveCheckCommands(model)
      .map(({ toolchain }) => toolchain)
      .filter((toolchain) => !providedToolchains.includes(toolchain));
    for (const toolchain of toolchains) {
      try {
        this.toolchain.resolve(toolchain);
      } catch (error) {
        if (!(error instanceof ToolchainNotFoundException)) {
          throw error;
        }
        collector.add({
          code: error.diagnosticCode,
          severity: DiagnosticSeverity.warning,
          message: `The ${target} SDK was written but not checked: ${error.message}`,
          location: { spec: null, config: null, surface: null },
          target,
          fix: null,
        });
        return `${error.toolchain.tool} was not found`;
      }
    }
    return null;
  }

  /**
   * Runs one declared command of a step, and turns its failure into the step's diagnostic.
   *
   * @param request - the target, the step, the working directory and what the command may name.
   * @param declaredCommand - the command, as the target's writer declares it.
   * @param collector - receives the failure.
   * @returns `true` when it passed.
   * @throws CheckCommandUnavailableException when a `nodePackage` command is not installed.
   */
  async runStepCommand(
    request: ICheckCommandRequest,
    declaredCommand: ITargetCheckCommand,
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    const checkCommand =
      request.checkPaths === undefined
        ? declaredCommand
        : fillCheckPaths(declaredCommand, request.checkPaths);
    const invocation = this.resolveInvocationOrReport(request, checkCommand, collector);
    if (invocation === null) {
      return false;
    }
    const outcome = this.toCheckCommandOutcome(
      await this.spawn(request, checkCommand, invocation, outputEndChars),
    );
    if (outcome.succeeded) {
      return true;
    }
    collector.add(
      toCheckStepDiagnostic(request, checkCommand, outcome, this.childProcessService.isOffline),
    );
    return false;
  }

  /**
   * Runs one command a caller chose for a target, beside the writer's declared steps: the type
   * check post-merge vetting runs over an integrated tree (F37, M6b task 570-V).
   *
   * @param request - the target, the working directory and the extra environment variables; the
   *   step only names what the command is.
   * @param checkCommand - the command.
   * @returns how it ended, with everything it printed (up to {@link fullOutputLimitChars} at each
   *   end) beside the excerpt, which alone is cut for display; nothing is reported, so the caller
   *   decides what a failure means.
   * @throws ToolchainNotFoundException when the command's toolchain is not on the machine.
   * @throws CheckCommandUnavailableException when a `nodePackage` command is not installed, or the
   *   command did not run to its end (it could not start, or ran past the time limit): no verdict.
   */
  async runCommand(
    request: ICheckCommandRequest,
    checkCommand: IToolCommand,
  ): Promise<IFullCheckCommandOutcome> {
    const invocation = this.resolveInvocation(request, checkCommand);
    const childOutcome = await this.spawn(request, checkCommand, invocation, fullOutputLimitChars);
    if (childOutcome.timedOut || childOutcome.spawnError !== null) {
      throw new CheckCommandUnavailableException(
        request.target,
        `${checkCommand.command} ${this.describeEnding(childOutcome)}`,
      );
    }
    return {
      ...this.toCheckCommandOutcome(this.capForDisplay(childOutcome)),
      output: childOutcome.output.replace(lineBreakPattern, '\n'),
    };
  }

  /**
   * Cuts a fully captured child's output to the display limit, as if it had run with
   * `outputEndChars`, so its excerpt reads as every other check's.
   *
   * @param childOutcome - how the child ended, its output captured up to `fullOutputLimitChars`.
   * @returns the same ending with its head and tail cut to `outputEndChars`.
   */
  private capForDisplay(childOutcome: IChildProcessOutcome): IChildProcessOutcome {
    const { output, outputHead } = childOutcome;
    const isOutputCut = childOutcome.isOutputCut || output.length > 2 * outputEndChars;
    return {
      ...childOutcome,
      outputHead: (childOutcome.isOutputCut ? outputHead : output).slice(0, outputEndChars),
      output: isOutputCut ? output.slice(-outputEndChars) : output,
      isOutputCut,
    };
  }

  /**
   * Starts a resolved command in the request's directory, within the time and output limits, with
   * colour off and the command's and the request's variables set.
   *
   * @param request - the working directory and the extra environment variables.
   * @param checkCommand - the command, for its own variables.
   * @param invocation - what to start.
   * @param outputLimitChars - how much of its output to keep at each end.
   * @returns how the child ended.
   */
  private spawn(
    request: ICheckCommandRequest,
    checkCommand: IToolCommand,
    invocation: IToolInvocation,
    outputLimitChars: number,
  ): Promise<IChildProcessOutcome> {
    return this.childProcessService.run({
      ...invocation,
      cwd: request.workingDirectory,
      environment: {
        ...plainOutputEnvironment,
        ...toToolEnvironment(checkCommand),
        ...request.environment,
      },
      timeoutMs: this.timeoutMs,
      outputLimitChars,
      isEnvironmentIsolated: false,
    });
  }

  /**
   * Resolves a command's invocation, turning a missing toolchain into a `Toolchain/NotFound`
   * diagnostic instead of letting the exception escape.
   *
   * @returns the invocation, or `null` when the toolchain is not on the machine.
   */
  private resolveInvocationOrReport(
    request: ICheckCommandRequest,
    checkCommand: IToolCommand,
    collector: DiagnosticCollector,
  ): IToolInvocation | null {
    try {
      return this.resolveInvocation(request, checkCommand);
    } catch (error) {
      if (!(error instanceof ToolchainNotFoundException)) {
        throw error;
      }
      collector.add({
        code: error.diagnosticCode,
        severity: DiagnosticSeverity.error,
        message: `The ${request.target} ${request.step} step could not run: ${error.message}`,
        location: { spec: null, config: null, surface: null },
        target: request.target,
        fix: null,
      });
      return null;
    }
  }

  /**
   * Works out what to start for a command: Node with the installed bin for a `nodePackage`
   * command, Node with the script for a pyright that resolves to its `index.js`, and the
   * toolchain's own executable with the command's arguments for any other kind.
   *
   * @throws ToolchainNotFoundException when the command's toolchain is not on the machine.
   * @throws CheckCommandUnavailableException when a `nodePackage` command is not installed.
   */
  private resolveInvocation(
    request: ICheckCommandRequest,
    checkCommand: IToolCommand,
  ): IToolInvocation {
    const { target, checkEnvironment } = request;
    const environmentInvocation =
      checkEnvironment === undefined
        ? null
        : this.resolveEnvironmentInvocation(checkCommand, checkEnvironment);
    if (environmentInvocation !== null) {
      return environmentInvocation;
    }
    const executable = this.toolchain.resolve(checkCommand.toolchain);
    if (checkCommand.toolchain === ToolchainKind.nodePackage) {
      return {
        command: executable,
        args: [
          this.resolveInstalledPath(target, checkCommand.command, request.commandDirectories),
          ...checkCommand.args,
        ],
      };
    }
    if (
      checkCommand.toolchain === ToolchainKind.pyright &&
      executable.toLowerCase().endsWith('.js')
    ) {
      // A seeded pyright is the npm package's `index.js`, a Node script (stack decisions v4, S10, carried from v3).
      const node = this.toolchain.resolve(ToolchainKind.nodePackage);
      return { command: node, args: [executable, ...checkCommand.args] };
    }
    return { command: executable, args: checkCommand.args };
  }

  /**
   * Works out what to start for a command on a toolchain the check environment provides (M18 task
   * 1350): the environment's Python for `python`, and its pinned pyright, on Node when it is the npm
   * package's `index.js`, with `--pythonpath` set to that Python for `pyright`.
   *
   * @returns the invocation, or `null` for a command on any other toolchain.
   */
  private resolveEnvironmentInvocation(
    checkCommand: IToolCommand,
    checkEnvironment: ICheckEnvironment,
  ): IToolInvocation | null {
    const { pythonInterpreter, pyright } = checkEnvironment;
    if (checkCommand.toolchain === ToolchainKind.python) {
      return { command: pythonInterpreter, args: checkCommand.args };
    }
    if (checkCommand.toolchain !== ToolchainKind.pyright) {
      return null;
    }
    const args = [...checkCommand.args, '--pythonpath', pythonInterpreter];
    return pyright.toLowerCase().endsWith('.js')
      ? { command: this.toolchain.resolve(ToolchainKind.nodePackage), args: [pyright, ...args] }
      : { command: pyright, args };
  }

  /**
   * Finds a package, or a file inside one, in the toolchain's `node_modules` directory when it
   * names one (`IToolchain.resolveModulesDirectory`), then in
   * stainlex's own installation by walking the `node_modules` directories above this file: a
   * check's toolchain (ruling G42; the directory, M6 task 596).
   *
   * @param target - the target whose check needs it, for the exception message.
   * @param specifier - a package (`ts-jest`, `@types/node`) or a path inside one, such as the bin
   *   `typescript/bin/tsc`.
   * @param directories - where to look instead, for a command that runs in a check workspace.
   * @returns its absolute path.
   * @throws CheckCommandUnavailableException when it is in none of the places.
   * @remarks
   * Not `require.resolve` on the specifier itself: a package's `exports` map may hide a bin path
   * (`jest/bin/jest.js` is exported only as `jest/bin/jest`), a bin is a file to run, not a module
   * to import, and a type package has no entry point at all.
   */
  resolveInstalledPath(target: string, specifier: string, directories?: readonly string[]): string {
    const modulesDirectory = this.toolchain.resolveModulesDirectory?.() ?? null;
    const searchDirectories = directories ?? [
      ...(modulesDirectory === null ? [] : [modulesDirectory]),
      ...(this.nodeRequire.resolve.paths(specifier) ?? []),
    ];
    const found = searchDirectories
      .map((directory) => join(directory, specifier))
      .find((candidate) => existsSync(candidate));
    if (found === undefined) {
      const toolchainDirectoryNote = modulesDirectory === null ? '' : ` nor in ${modulesDirectory}`;
      throw new CheckCommandUnavailableException(
        target,
        `${specifier} is not installed with stainlex${toolchainDirectoryNote}`,
      );
    }
    return found;
  }

  /**
   * Says how a command ended, keeping the head and the tail of everything it printed.
   *
   * @remarks
   * The excerpt is LF only, so a diagnostic reads the same from every platform's tools. Output that
   * fits in both ends is kept whole; longer output keeps its first whole lines, a marker saying how
   * much was left out, and its last whole lines (a cut end never starts or stops mid-word).
   */
  private toCheckCommandOutcome(childOutcome: IChildProcessOutcome): ICheckCommandOutcome {
    return {
      succeeded: childOutcome.exitCode === 0 && !childOutcome.timedOut,
      summary: this.describeEnding(childOutcome),
      outputExcerpt: this.excerptOutput(childOutcome),
    };
  }

  /**
   * Joins the head and the tail of a command's output: all of it when the two ends cover it, else
   * the head's whole lines, a marker and the tail's whole lines.
   */
  private excerptOutput(childOutcome: IChildProcessOutcome): string {
    const { outputHead, output, outputChars, isOutputCut } = childOutcome;
    const unseenChars = outputChars - outputHead.length - output.length;
    if (!isOutputCut || unseenChars <= 0) {
      const whole = isOutputCut
        ? outputHead + output.slice(output.length - (outputChars - outputHead.length))
        : output;
      return whole.replace(lineBreakPattern, '\n').trim();
    }
    const head = outputHead.replace(lineBreakPattern, '\n');
    const tail = output.replace(lineBreakPattern, '\n');
    const headLines = head.slice(0, head.lastIndexOf('\n') + 1);
    const tailLines = tail.slice(tail.indexOf('\n') + 1);
    return `${headLines}[... ${String(unseenChars)} characters of output left out ...]\n${tailLines}`.trim();
  }

  /**
   * How a command ended, in words.
   */
  private describeEnding(childOutcome: IChildProcessOutcome): string {
    if (childOutcome.timedOut) {
      return `timed out after ${this.timeoutMs} ms and was stopped`;
    }
    if (childOutcome.spawnError !== null) {
      return childOutcome.spawnError;
    }
    return childOutcome.exitCode === null
      ? `killed by ${childOutcome.signal ?? 'a signal'}`
      : `exited with code ${childOutcome.exitCode}`;
  }
}
