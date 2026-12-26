/**
 * One target key the conformance overlay writes into a fixture's config when the fixture sets none
 * of the keys the default stands in for (M5 task 461-M).
 *
 * @remarks
 * Every path is relative to `targets.<target>`.
 */
export interface IConformanceOverlayDefault {
  /** Where the default is written, such as `['options', 'go_module_path_override']`. */
  keyPath: readonly string[];
  /** The value written. */
  value: string | boolean;
  /** The paths that, when any is set in the fixture's config, stop the default being written. */
  unlessSet: ReadonlyArray<readonly string[]>;
}
