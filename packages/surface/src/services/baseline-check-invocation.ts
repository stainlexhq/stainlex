import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import {
  type IProcessRunner,
  type IToolchain,
  type IToolCommand,
  pyrightGoldenToolchainVersion,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { BaselineCheckUnavailableException } from '../exceptions/baseline-check-unavailable.exception.js';
import type { IBaselineCheckLimits } from '../interfaces/i-baseline-check-limits.js';
import type { ICheckEnvironment } from '../interfaces/i-check-environment.js';
import type { IToolInvocation } from '../interfaces/i-tool-invocation.js';

const nodeRequire = createRequire(import.meta.url);

/** The command that prints pyright's version, `pyright 1.1.399`. */
const pyrightVersionCommand: IToolCommand = {
  command: 'pyright',
  toolchain: ToolchainKind.pyright,
  args: ['--version'],
};

/** The version in what `pyright --version` prints. */
const pyrightVersionPattern = /pyright (\d+\.\d+\.\d+)/;

/**
 * Finds a `nodePackage` command's installed bin and says to run it on Node.
 *
 * @remarks
 * A package bin is found in the toolchain's `node_modules` directory when it names one
 * (`IToolchain.resolveModulesDirectory`, M6 task 596), then by walking the `node_modules`
 * directories above this file, as the check runner does, not through `require.resolve`, because a
 * package's `exports` may hide a bin path.
 *
 * @param toolchain - names the toolchain's `node_modules` directory.
 * @param executable - the Node executable the bin runs on.
 * @param command - the command, whose `command` names the package bin.
 * @returns the executable and its arguments.
 * @throws BaselineCheckUnavailableException when the command's package is not installed.
 */
function resolveNodePackageInvocation(
  toolchain: IToolchain,
  executable: string,
  command: IToolCommand,
): IToolInvocation {
  const modulesDirectory = toolchain.resolveModulesDirectory?.() ?? null;
  const installed = [
    ...(modulesDirectory === null ? [] : [modulesDirectory]),
    ...(nodeRequire.resolve.paths(command.command) ?? []),
  ]
    .map((directory) => join(directory, command.command))
    .find((candidate) => existsSync(candidate));
  if (installed === undefined) {
    const toolchainDirectoryNote = modulesDirectory === null ? '' : ` nor in ${modulesDirectory}`;
    throw new BaselineCheckUnavailableException(
      command.command,
      `${command.command} is not installed with stainlex${toolchainDirectoryNote}`,
    );
  }
  return { executable, args: [installed, ...command.args] };
}

/**
 * Works out what to start for a check command: Node with the installed bin for a `nodePackage`
 * command, Node with the script for a pyright that resolves to its npm `index.js`, the toolchain's
 * own executable with the command's arguments for any other kind.
 *
 * @remarks
 * With a Python check environment (M18 task 1352), a `pyright` command runs the environment's pinned
 * pyright with `--pythonpath` set to its interpreter, and a `python` command runs on its interpreter;
 * neither is looked up on `PATH`.
 *
 * @param toolchain - finds each toolchain's executable.
 * @param command - the command.
 * @param environment - the Python check environment, when the target has one.
 * @returns the executable and its arguments.
 * @throws ToolchainNotFoundException when the command's toolchain is not on the machine.
 * @throws BaselineCheckUnavailableException when a `nodePackage` command's package is not installed.
 */
export function resolveToolInvocation(
  toolchain: IToolchain,
  command: IToolCommand,
  environment?: ICheckEnvironment,
): IToolInvocation {
  const { executable, args } = resolveProgram(toolchain, command, environment);
  if (command.toolchain === ToolchainKind.pyright && executable.toLowerCase().endsWith('.js')) {
    // A seeded pyright is the npm package's `index.js`, a Node script (stack decisions v4, S10, carried from v3).
    return {
      executable: toolchain.resolve(ToolchainKind.nodePackage),
      args: [executable, ...args],
    };
  }
  return command.toolchain === ToolchainKind.nodePackage
    ? resolveNodePackageInvocation(toolchain, executable, command)
    : { executable, args };
}

/**
 * Picks the program a command starts and its arguments: the check environment's interpreter or pinned
 * pyright (with `--pythonpath`) when it has one for the command's toolchain, else the toolchain's own.
 *
 * @param toolchain - finds each toolchain's executable.
 * @param command - the command.
 * @param environment - the Python check environment, when the target has one.
 * @returns the program, which may still be a Node script, and its arguments.
 */
function resolveProgram(
  toolchain: IToolchain,
  command: IToolCommand,
  environment?: ICheckEnvironment,
): IToolInvocation {
  if (environment !== undefined && command.toolchain === ToolchainKind.python) {
    return { executable: environment.pythonInterpreter, args: command.args };
  }
  if (environment !== undefined && command.toolchain === ToolchainKind.pyright) {
    return {
      executable: environment.pyright,
      args: [...command.args, '--pythonpath', environment.pythonInterpreter],
    };
  }
  return { executable: toolchain.resolve(command.toolchain), args: command.args };
}

/**
 * Reads the version of the pyright a check runs on, by running `pyright --version` the way the check
 * runs pyright (through `resolveToolInvocation`), so the version read is the one that checks.
 *
 * @param toolchain - finds pyright, and the Node it runs on when it is the npm package's script.
 * @param runner - runs `pyright --version`.
 * @param limits - the time and output bounds of the run.
 * @param environment - the Python check environment whose pyright is read, when the target has one.
 * @returns the version, such as `1.1.399`; or `null` when the command fails or prints none.
 * @throws ToolchainNotFoundException when pyright is not on the machine.
 */
export async function readPyrightVersion(
  toolchain: IToolchain,
  runner: IProcessRunner,
  limits: IBaselineCheckLimits,
  environment?: ICheckEnvironment,
): Promise<string | null> {
  const invocation = resolveToolInvocation(toolchain, pyrightVersionCommand, environment);
  const outcome = await runner.run({
    command: invocation.executable,
    args: invocation.args,
    cwd: tmpdir(),
    environment: {},
    timeoutMs: limits.timeoutMs,
    outputLimitChars: limits.outputLimitChars,
    isEnvironmentIsolated: false,
  });
  return outcome.exitCode === 0 ? (pyrightVersionPattern.exec(outcome.output)?.[1] ?? null) : null;
}

/**
 * Builds the `Toolchain/VersionMismatch` Warning of a baseline check whose pyright is not the pinned
 * one (M18 decision H-2 (d)): the check still runs on it, and the Warning says why its errors may
 * differ from the pinned version's.
 *
 * @param target - the target the Warning names.
 * @param foundVersion - what `readPyrightVersion` read, or `null` when it read none.
 * @returns the Warning naming the found and the pinned version; or `null` when pyright is the
 *   pinned version.
 */
export function buildPyrightMismatchDiagnostic(
  target: string,
  foundVersion: string | null,
): IDiagnostic | null {
  if (foundVersion === pyrightGoldenToolchainVersion) {
    return null;
  }
  const found =
    foundVersion === null
      ? 'a pyright whose version is unreadable (`pyright --version` failed)'
      : `pyright ${foundVersion}`;
  return {
    code: 'Toolchain/VersionMismatch',
    severity: DiagnosticSeverity.warning,
    message: `The baseline check runs ${found}, not the pinned pyright ${pyrightGoldenToolchainVersion}, so its errors may differ from the pinned version's; only the errors the baseline does not have are reported.`,
    location: { spec: null, config: null, surface: null },
    target,
    fix: null,
  };
}
