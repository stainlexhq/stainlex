import type { TargetCheckStep } from '@stainlex/writer-kit';

import type { ICheckEnvironment } from './i-check-environment.js';
import type { ICheckPaths } from './i-check-paths.js';

/**
 * One check step to run against one target's generated output.
 */
export interface ICheckCommandRequest {
  /** The target name, for example `typescript`. */
  target: string;
  /** The step to run. */
  step: TargetCheckStep;
  /**
   * The directory the command runs in: the target's check-only config directory, which points the
   * command at the generated files, or the generated files themselves for a target with none.
   */
  workingDirectory: string;
  /**
   * Variables the command needs on top of stainlex's own environment, for example
   * `TEST_API_BASE_URL` for a test step that runs against the mock server. Empty when none.
   */
  environment: Readonly<Record<string, string>>;
  /**
   * The folders a command can name (M10 task 815); absent for a run whose target's commands name none.
   */
  checkPaths?: ICheckPaths;
  /**
   * The target's check environment (M18 task 1350): a `python` command runs on its interpreter and a
   * `pyright` one on its pinned pyright, given `--pythonpath` with that interpreter. Absent for a
   * target whose commands need none.
   */
  checkEnvironment?: ICheckEnvironment;
  /**
   * Where a `nodePackage` command is looked for instead of stainlex's own installation: the folders of a check
   * workspace. Absent for a command that checks the SDK itself.
   */
  commandDirectories?: readonly string[];
  /**
   * The targets it is built on that this run does not build, so its checks read the output of an earlier
   * run; absent when there is none.
   */
  earlierDependencies?: readonly string[];
}
