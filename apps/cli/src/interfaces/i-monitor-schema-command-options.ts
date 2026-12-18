/**
 * The flags of `stainlex monitor schema`, as commander parses them (F48, design §3.4).
 */
export interface IMonitorSchemaCommandOptions {
  /** `--report`: print the run report's schema instead of the check file's; `false` when not given. */
  report: boolean;
  /** `--settings`: print the schema of `monitors/config.yml` instead (M17 appendix §B); `false` when not given. */
  settings: boolean;
}
