import type { IProjectCheckContext } from '../interfaces/i-project-check-context.js';
import type { IProjectCheckResult } from '../interfaces/i-project-check-result.js';

/**
 * Checks a target that is part of the user's own project, such as M20's docs site, where the commands to
 * run depend on that project: its package manager, its lockfile and its own scripts (M20 task 1553).
 *
 * @remarks
 * A writer that has one (`ITargetWriter.projectCheck`) is checked by it alone: its `resolveCheckCommands`
 * is not asked. It starts no process itself and reports nothing itself, so core keeps the one spawn path
 * and the one collector.
 */
export interface IProjectCheck {
  /**
   * Checks the project, in place, after the target's files were written into it.
   *
   * @param context - the project, the run's options and the way to run a command.
   * @returns how the check ended and what it found.
   * @throws ToolchainNotFoundException when a program it needs is not on the machine: core reports
   *   the target as written and not checked.
   */
  check(context: IProjectCheckContext): Promise<IProjectCheckResult>;
}
