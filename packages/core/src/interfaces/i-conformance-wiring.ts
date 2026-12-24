import type { IConformanceDirectories } from '@stainlex/conformance';
import type { YamlSourceService } from '@stainlex/source-positions';
import type { IConformanceDriver, IToolchain } from '@stainlex/writer-kit';

import type { BuildService } from '../services/build.service.js';
import type { CheckCommandRunnerService } from '../services/check-command-runner.service.js';
import type { ChildProcessService } from '../services/child-process.service.js';
import type { PythonCheckEnvironmentService } from '../services/python-check-environment.service.js';

/**
 * What the composition root hands the conformance wiring: the services it shares with the rest of
 * the pipeline, and the drivers (unconfirmed name).
 */
export interface IConformanceWiring {
  /**
   * Builds each fixture's SDK through a pipeline over the run's target alone, by target, so a run
   * reserves only its own target's type names and builds only its own target (ruling ON-22, review
   * of task 325).
   */
  buildServicesByTarget: ReadonlyMap<string, BuildService>;
  /** Resolves each driver's compiler from stainlex's own installation. */
  checkCommandRunnerService: CheckCommandRunnerService;
  /** Runs each driver and each driver compile, so `stop` and `kill` reach them. */
  childProcessService: ChildProcessService;
  /** Prepares the Python drivers' environments outside a source checkout (M18 task 1355). */
  pythonCheckEnvironmentService: PythonCheckEnvironmentService;
  /** The run's YAML parser, which the scenario loader shares. */
  yamlSourceService: YamlSourceService;
  /** Resolves the executable each driver's compile and run commands run on. */
  toolchain: IToolchain;
  /** Every target's conformance driver. */
  drivers: readonly IConformanceDriver[];
  /** Where the scenarios and fixtures are read and the fixtures built. */
  directories: IConformanceDirectories;
}
