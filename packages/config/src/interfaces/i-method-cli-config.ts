import type { CliOutputFormatName } from '../constants/target-schema-fragments.constant.js';

/**
 * `resources.<r>.methods.<m>.cli` (F30): how the method appears as a CLI command.
 */
export interface IMethodCliConfig {
  /** Whether the method becomes a CLI command. Absent means `true` ([SCH]). */
  readonly enabled?: boolean;
  /** A GJSON filter applied to the response by default. */
  readonly filter?: string;
  /** The default output format, which `--format` overrides; `jsonl` is accepted (task 705). */
  readonly format?: CliOutputFormatName;
}
