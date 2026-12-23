/**
 * What a ready Python check environment gives the check commands (design 3 §9.2): the venv's
 * interpreter and the pinned pyright, which a build's checks and `diff --breaking`'s baseline check
 * both run on instead of anything on `PATH`.
 */
export interface ICheckEnvironment {
  /** The venv's Python: a `python` command runs on it, and pyright is given it as `--pythonpath`. */
  pythonInterpreter: string;
  /** The pinned pyright: the npm package's `index.js`, or the executable `STAINLEX_TOOLCHAIN_PYRIGHT` names. */
  pyright: string;
}
