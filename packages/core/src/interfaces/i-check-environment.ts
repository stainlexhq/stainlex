/**
 * What a ready Python check environment gives the check commands (design 3 §9.2).
 */
export interface ICheckEnvironment {
  /** The venv's Python: a `python` command runs on it, and pyright is given it as `--pythonpath`. */
  pythonInterpreter: string;
  /** The pinned pyright: the npm package's `index.js`, or the executable `STAINLEX_TOOLCHAIN_PYRIGHT` names. */
  pyright: string;
}
