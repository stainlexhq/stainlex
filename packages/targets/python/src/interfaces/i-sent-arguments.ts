import type { IPythonArgument } from './i-python-argument.js';
import type { IPythonWholeBody } from './i-python-whole-body.js';

/**
 * The keyword arguments a method sends in one location, which one params transform carries.
 */
export interface ISentArguments {
  /** The arguments sent there, in request order. */
  arguments: readonly IPythonArgument[];
  /** The body sent whole among them, transformed as itself; `null` for none, and in the query. */
  wholeBody: IPythonWholeBody | null;
}
