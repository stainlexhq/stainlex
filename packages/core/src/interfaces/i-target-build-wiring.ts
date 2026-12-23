import type { CheckCommandRunnerService } from '../services/check-command-runner.service.js';
import type { PythonCheckEnvironmentService } from '../services/python-check-environment.service.js';
import type { TargetBuildService } from '../services/target-build.service.js';

/**
 * What `createTargetBuildWiring` returns: the check runner, the Python check environment and the target build service built over them.
 */
export interface ITargetBuildWiring {
  /** Runs each target's check commands; the conformance run resolves installed packages through it too. */
  checkCommandRunnerService: CheckCommandRunnerService;
  /** Prepares the Python check environment, which `diff --breaking`'s baseline check runs on too. */
  pythonCheckEnvironmentService: PythonCheckEnvironmentService;
  /** Writes each enabled, shipped target. */
  targetBuildService: TargetBuildService;
}
