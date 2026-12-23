import type { IProcessRunner } from '@stainlex/writer-kit';

import type { ToolchainService } from '../services/toolchain.service.js';
import type { ICheckEnvironmentListener } from './i-check-environment-listener.js';

/**
 * The collaborators and settings of the Python check environment, grouped so the constructor stays
 * within the parameter cap.
 */
export interface IPythonCheckEnvironmentParts {
  /** Runs uv, npm and the venv's Python; production binds core's `ChildProcessService`. */
  processRunner: IProcessRunner;
  /** Resolves uv, npm and Node, and finds the pinned pyright. */
  toolchainService: ToolchainService;
  /** The stainlex cache directory, under which the environments live (`EnvService.resolveCacheDirectory`). */
  cacheDirectory: string;
  /** How long one install command may run. */
  timeoutMs: number;
  /** Hears a wait for another build's lock, so the front end can print it. */
  listener: ICheckEnvironmentListener;
}
