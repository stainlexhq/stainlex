import type { CliOutputFormat } from '../enums/cli-output-format.enum.js';

/**
 * How a method appears as a CLI command, from its `cli` block (F30, M8 task 707).
 */
export interface IMethodCliModel {
  /** Whether the method becomes a CLI command: `enabled`, default `true` ([SCH], cli.md). */
  isEnabled: boolean;
  /** The GJSON filter applied to the response by default: `filter`, or absent. */
  filter?: string;
  /** The default output format, which `--format` overrides: `format`, or absent. */
  format?: CliOutputFormat;
}
