import type { ToolchainKind } from '../enums/toolchain-kind.enum.js';
import type { IClock } from '../ports/clock.port.js';
import type { IFileSystem } from '../ports/file-system.port.js';
import type { IChildProcessOutcome } from './i-child-process-outcome.js';
import type { IProjectCommand } from './i-project-command.js';

/** What a target's own project check works with (M20 task 1553). */
export interface IProjectCheckContext {
  /** The project's absolute path: the target's output path. */
  readonly projectPath: string;
  /** Whether the slow part is skipped (`--skip-tests`). */
  readonly isTestStepSkipped: boolean;
  /** Whether nothing may use the network (`--offline`). */
  readonly isOffline: boolean;
  /** Reads the project's files. */
  readonly fileSystem: Pick<IFileSystem, 'exists' | 'readFile'>;
  /** Tells when a step started, to know its output from an earlier run's. */
  readonly clock: IClock;
  /**
   * Runs one command in the project's folder, with no shell and within the caller's time limit.
   *
   * @param command - the toolchain, the arguments and the variables.
   * @returns how it ended, with everything it printed.
   * @throws ToolchainNotFoundException when the toolchain is not on the machine.
   */
  run(command: IProjectCommand): Promise<IChildProcessOutcome>;
  /**
   * Finds a program a command takes as an argument.
   *
   * @param kind - the program.
   * @returns its absolute path; `null` when it is not on the machine.
   */
  findToolchain(kind: ToolchainKind): string | null;
}
