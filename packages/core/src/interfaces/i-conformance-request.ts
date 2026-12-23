/**
 * What `runConformance` is asked to run (F20).
 */
export interface IConformanceRequest {
  /** The target whose conformance driver runs the scenarios, such as `typescript`. */
  target: string;
  /**
   * The `--scenario` patterns, or `null` to run every scenario and audit the contract rows (MB-14).
   * Each is matched against `<row>/<id>` and `<id>`; `*` matches any run of characters except `/`.
   */
  scenarioPatterns: readonly string[] | null;
  /**
   * The path to the JS runtime executable file that runs the drivers (`--runtime`), relative paths resolved against the current directory and never a command name, or `null` for the Node that runs
   * stainlex. The driver compile always uses stainlex's own Node.
   */
  runtime: string | null;
  /**
   * Whether `--isolated` is on (OD-68(b)): the run copies the fixtures it needs into a fresh
   * `run-<suffix>/` under the built fixtures directory, builds them there, and removes that directory
   * when it ends, so runs in one checkout never share a built fixture. Off, the fixtures build into
   * the shared built fixtures directory and stay there (D78).
   */
  isIsolated: boolean;
  /**
   * The `--build-variant` (M5 task 463): the name of the one driver build variant to build and run,
   * such as Go's `v2`, or `null` to run every build variant in the driver's order. Result ids keep
   * their `@<buildVariant>/<runVariant>` suffix either way, so a selected run's ids match a full
   * run's.
   */
  buildVariant: string | null;
  /**
   * Whether `--offline` is on (M18 task 1355): outside a stainlex source checkout, the Python and Go
   * drivers use only what is already in the cache, and a cold cache is refused with exit `2`. Absent
   * or `false`, they install online on first use. A checkout is offline either way.
   */
  isOffline?: boolean;
}
