import type { ILoadedScenario, IScenarioResult, IScenarioRunContext } from '@stainlex/conformance';
import type {
  IChildProcessOutcome,
  IChildProcessRequest,
  IConformanceDriver,
  IToolchain,
} from '@stainlex/writer-kit';

import type { IBuildRequest } from './i-build-request.js';
import type { IBuildWithModel } from './i-build-with-model.js';
import type { IConformanceEnvironmentRequest } from './i-conformance-environment-request.js';
import type { IFixtureDirectories } from './i-fixture-directories.js';

/**
 * The collaborators of `ConformanceRunnerService`, grouped so the constructor stays within the
 * parameter cap (unconfirmed name). Its fixture and built-fixture directories are the run's
 * `IConformanceDirectories`; the scenarios directory is read by `loadScenarios`.
 */
export interface IConformanceRunnerParts extends IFixtureDirectories {
  /** Builds one fixture's SDK through the pipeline and returns the model it wrote from. */
  buildWithModel: (request: IBuildRequest) => Promise<IBuildWithModel>;
  /** Loads every scenario, sorted by path. */
  loadScenarios: () => Promise<ILoadedScenario[]>;
  /** Runs one scenario against a built fixture's driver. */
  runScenario: (loaded: ILoadedScenario, context: IScenarioRunContext) => Promise<IScenarioResult>;
  /** Runs a driver's compile command: core's one child-process service. */
  runChildProcess: (request: IChildProcessRequest) => Promise<IChildProcessOutcome>;
  /** Finds a package, or a file inside one, in stainlex's own installation. */
  resolveInstalledPath: (target: string, specifier: string) => string;
  /** Resolves the executable each driver's compile and run commands run on. */
  toolchain: IToolchain;
  /** Every target's conformance driver. */
  drivers: readonly IConformanceDriver[];
  /** The CPUs available, which bound how many scenarios run at once. */
  cpuCount: number;
  /** How long a driver's compile may run, in milliseconds. */
  compileTimeoutMs: number;
  /**
   * Prepares the Python environment a driver asks for outside a source checkout
   * (`IConformanceDriver.resolveCachedEnvironment`): `PythonCheckEnvironmentService.prepareConformance`.
   */
  prepareCachedEnvironment: (request: IConformanceEnvironmentRequest) => Promise<void>;
  /**
   * Reads stainlex's own environment, which a prepare command inherits, so an appended variable
   * (`IToolEnvironmentVariable.isAppended`) is added to its inherited value (fix round 2).
   */
  resolveProcessEnvironment: () => NodeJS.ProcessEnv;
}
