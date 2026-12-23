import type { IProcessRunner, ITargetWriter } from '@stainlex/writer-kit';

import type { CheckCommandRunnerService } from '../services/check-command-runner.service.js';
import type { PythonCheckEnvironmentService } from '../services/python-check-environment.service.js';
import type { TargetBuildService } from '../services/target-build.service.js';

/**
 * What `createIntegrationService` is given by the composition root.
 */
export interface IIntegrationWiring {
  /**
   * The one child-process service, which runs every git command, and the Go merge's `go` and
   * `gofmt`.
   */
  runner: IProcessRunner;
  /** Builds and checks each target. */
  targetBuildService: TargetBuildService;
  /** The registered writers' targets. */
  shippedTargets: readonly string[];
  /** The registered writers, whose type checks vet each merged pick (570-V). */
  writers: readonly ITargetWriter[];
  /** Runs those type checks, as it runs the build's own check steps. */
  checkCommandRunnerService: CheckCommandRunnerService;
  /** Resolves, and installs when absent, the pinned pyright those checks run. */
  pythonCheckEnvironmentService: PythonCheckEnvironmentService;
  /** The generator's version. */
  generatorVersion: string;
}
