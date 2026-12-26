import type { TargetCheckStep } from '../enums/target-check-step.enum.js';

import type { ICheckWorkspace } from './i-check-workspace.js';
import type { IToolCommand } from './i-tool-command.js';

/**
 * One command that checks a target's generated output, declared by the target writer and executed
 * generically by the check runner.
 *
 * @remarks
 * The target declares the command rather than the runner knowing it, so the runner has no
 * per-language knowledge and adding a target stays "register one writer, change nothing else".
 * Its `command` is a package bin specifier such as `typescript/bin/tsc`, resolved from stainlex's own
 * installation, never from above the output directory.
 */
export interface ITargetCheckCommand extends IToolCommand {
  /** Which verification step this command performs. */
  step: TargetCheckStep;
  /**
   * The workspace the command runs in, for a package that is not the SDK itself; absent for a command that checks the
   * SDK. All such commands of one target share one workspace. A `nodePackage` command is then looked for in the
   * workspace, and next in the packages installed for it.
   */
  workspace?: ICheckWorkspace;
}
