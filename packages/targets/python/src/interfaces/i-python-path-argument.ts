/**
 * One path parameter a method's path template is filled with, positional or keyword.
 */
export interface IPythonPathArgument {
  /** The Python name, which the path template's placeholder is renamed to. */
  name: string;
  /**
   * Its annotation: `str`, or `int`, `float` or `bool` for a scalar the spec types so
   * (`P src/gcore/resources/fastedge/apps/apps.py:375-377@a64efa11`, gcore-python, `app_id: int`).
   */
  annotation: string;
}
