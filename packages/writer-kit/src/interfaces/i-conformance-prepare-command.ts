import type { IToolCommand } from './i-tool-command.js';

/**
 * One command that prepares a conformance driver with its fixture's SDK (F20; M18 task 1355).
 */
export interface IConformancePrepareCommand extends IToolCommand {
  /**
   * Whether the command only asks if what the driver needs is already in the cache, under `--offline`:
   * its failure is the clean refusal `ConformanceSeedMissingException` (exit `2`), not a fixture build
   * failure. Absent for an ordinary prepare command.
   */
  isCacheProbe?: boolean;
}
