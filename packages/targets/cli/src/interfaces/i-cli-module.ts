import type { CliConformanceDriver } from '../services/cli.conformance-driver.js';
import type { CliWriter } from '../services/cli.writer.js';

/**
 * What the target-cli package hands the composition root (F30; M8 task 713, from M10 task 790's
 * interface).
 */
export interface ICliModule {
  /** The CLI writer, registered as a preview target. */
  cliWriter: CliWriter;
  /** The CLI's conformance driver, which builds the Go SDK beside the CLI (seam S7). */
  cliConformanceDriver: CliConformanceDriver;
}
