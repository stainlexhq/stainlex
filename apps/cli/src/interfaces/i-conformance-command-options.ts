/**
 * The flags of `stainlex conformance`, as commander parses them (F42, MB-14).
 */
export interface IConformanceCommandOptions {
  /** `--target <t>`: the target whose conformance driver runs the scenarios. */
  target: string;
  /**
   * Every `--scenario <pattern>`, in order. Empty when none was given, which runs every scenario
   * and audits the contract rows.
   */
  scenario: string[];
  /** `--runtime <executable>`: the path to the JS runtime executable file that runs the drivers, not a command name; absent for stainlex's own Node. */
  runtime?: string;
  /**
   * `--isolated`: build the fixtures in a fresh directory that is removed after the run (OD-68(b));
   * `false` when not given.
   */
  isolated: boolean;
  /** `--build-variant <name>`: the one driver build variant to run, such as Go's `v2`; absent for every one. */
  buildVariant?: string;
  /**
   * `--offline`: outside a source checkout, use only what the Python or Go driver already has in the cache;
   * `false` when not given.
   */
  offline: boolean;
}
