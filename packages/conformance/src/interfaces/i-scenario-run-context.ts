import type { IToolCommand } from '@stainlex/writer-kit';

/**
 * What a scenario run needs beyond the scenario: the target and its built fixture (unconfirmed name).
 */
export interface IScenarioRunContext {
  /** The target being run, such as `typescript`; it selects the divergence that applies, if any. */
  target: string;
  /**
   * The targets whose SDKs the target's own wraps, such as `go` for the CLI
   * (`IConformanceDriver.dependencyTargets`): where a scenario states no divergence for the target, theirs
   * applies. Absent for a target with none.
   */
  dependencyTargets?: readonly string[];
  /** The built fixture's root, where the driver runs, as an absolute operating-system path. */
  fixtureDirectory: string;
  /** The executable that runs the driver script (see `IDriverRunRequest.executable`). */
  executable: string;
  /** The driver's run command for that fixture, from `IConformanceDriver.runCommand`. */
  runCommand: IToolCommand;
}
