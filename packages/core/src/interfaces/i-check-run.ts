import type { ICheckEnvironment } from './i-check-environment.js';
import type { ICheckPaths } from './i-check-paths.js';

/** Where and with what one target's check commands run. */
export interface ICheckRun {
  /** Where the commands run: the check-only config directory, or the SDK for a target with no such configs. */
  workingDirectory: string;
  /** The target's check environment, `undefined` when it needs none. */
  checkEnvironment: ICheckEnvironment | undefined;
  /** The folders a command can name. */
  checkPaths: ICheckPaths;
  /** The targets it is built on that this run does not build. */
  earlierDependencies: readonly string[];
}
