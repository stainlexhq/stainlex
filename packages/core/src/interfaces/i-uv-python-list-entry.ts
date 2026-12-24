/**
 * One interpreter `uv python list <request> --output-format json` reports, installed or downloadable (fields
 * as uv 0.10.2 prints them; only those stainlex reads). M18 task 1355, fix round 1.
 */
export interface IUvPythonListEntry {
  /** The implementation, such as `cpython`. */
  implementation: string;
  /** The full version, such as `3.14.3`, or a pre-release such as `3.14.0rc1`. */
  version: string;
  /** The installed interpreter's executable, or `null` for one uv would download. */
  path: string | null;
  /**
   * The build: `default`, or a free-threaded or debug build (`freethreaded`, `debug`, `freethreaded+debug`), which
   * stainlex never picks (fix round 2).
   */
  variant: string;
}
