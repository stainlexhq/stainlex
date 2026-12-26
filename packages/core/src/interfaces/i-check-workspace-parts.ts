import type { IProcessRunner } from '@stainlex/writer-kit';

import type { CheckCommandRunnerService } from '../services/check-command-runner.service.js';
import type { ToolchainService } from '../services/toolchain.service.js';

/** The collaborators and settings of the check of a package beside the SDK (M9 task 765). */
export interface ICheckWorkspaceParts {
  /** Runs the workspace's commands. */
  checkCommandRunnerService: Pick<CheckCommandRunnerService, 'runStepCommand'>;
  /** Runs npm. */
  processRunner: IProcessRunner;
  /** Finds npm and Node. */
  toolchainService: Pick<ToolchainService, 'resolve'>;
  /** The stainlex cache directory, under which the packages are installed. */
  cacheDirectory: string;
  /** How long one install may run. */
  timeoutMs: number;
}
