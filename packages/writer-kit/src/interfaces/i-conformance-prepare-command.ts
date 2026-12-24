import type { IToolCommand } from './i-tool-command.js';

/**
 * One command that prepares a conformance driver with its fixture's SDK (F20; M18 task 1355).
 */
export interface IConformancePrepareCommand extends IToolCommand {
  /**
   * For a command that asks, under `--offline`, whether what the driver needs is already in the cache: the
   * output that says it is not, such as Go's `module lookup disabled by GOPROXY=off`. Its failure with that
   * output is the clean refusal `ConformanceSeedMissingException` (exit `2`); any other failure is a fixture
   * build failure (fix round 2). Absent for an ordinary prepare command.
   */
  cacheMissPattern?: RegExp;
}
