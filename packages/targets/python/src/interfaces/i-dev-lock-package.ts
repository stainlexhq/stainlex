/**
 * One package `requirements-dev.lock` pins (F22, M18 task 1353, H-20 (a)).
 */
export interface IDevLockPackage {
  /** The distribution name, normalised (lower case, `-`), as the lock writes it. */
  name: string;
  /** The exact version. */
  version: string;
  /**
   * The environment marker of a version that holds for some Pythons only (`python_full_version < '3.10'`), which
   * the uv form writes after ` ; `; `null` for a version that holds everywhere. The Rye form has none.
   */
  marker: string | null;
  /**
   * The locked packages that depend on it, and `projectToken` when the SDK itself does (a `[project]` dependency or
   * an extra's); the lock writes each, sorted, as a `# via` line.
   */
  dependants: readonly string[];
}
