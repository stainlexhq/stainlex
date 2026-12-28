import type { CheckCommandRunnerService } from '../services/check-command-runner.service.js';
import type { CheckWorkspaceService } from '../services/check-workspace.service.js';
import type { ChildProcessService } from '../services/child-process.service.js';
import type { ProjectCheckService } from '../services/project-check.service.js';
import type { PythonCheckEnvironmentService } from '../services/python-check-environment.service.js';

/**
 * What the composition root hands the target checks' wiring: the services they share with the rest
 * of the pipeline.
 */
export interface ITargetCheckWiring {
  /** Runs each lint and test command, and finds the toolchain in stainlex's own installation. */
  checkCommandRunnerService: CheckCommandRunnerService;
  /**
   * Runs the README block check's compiler and launches the mock server, so `stop` and `kill` reach
   * them.
   */
  childProcessService: ChildProcessService;
  /**
   * Names the `node_modules` directory `STAINLEX_TOOLCHAIN_NODE_MODULES` names, which the mock server
   * searches for Prism first, or `null` when it is unset. Asked at each start, because the action
   * names the directory only once it has installed the toolchain.
   */
  resolveToolchainModulesDirectory: () => string | null;
  /** Prepares a Python target's check environment in the user cache (M18 task 1350). */
  pythonCheckEnvironmentService: PythonCheckEnvironmentService;
  /** Runs a target's own project check (M20 task 1553). */
  readonly projectCheckService: ProjectCheckService;
  /** Checks the package a target writes beside its SDK (M9 task 765). */
  checkWorkspaceService: CheckWorkspaceService;
}
