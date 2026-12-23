/**
 * One argument a generated test passes (`PythonTestArgumentsService`).
 */
export interface IPythonTestArgument {
  /** The Python argument name. */
  name: string;
  /** The value, as Python source. */
  value: string;
  /** Whether it is a string path parameter, which the method guards and `test_path_params_<m>` empties in turn. */
  isGuardedPath: boolean;
  /** Whether it is the method's positional argument, written bare when it is the only parameter. */
  isPositional: boolean;
}
