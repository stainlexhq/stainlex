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
  /**
   * Whether they are a multipart upload's fields, transformed as the copied `body`; a raw upload's
   * query fields are a dict like any other (task 1433).
   */
  isMultipart: boolean;
}
