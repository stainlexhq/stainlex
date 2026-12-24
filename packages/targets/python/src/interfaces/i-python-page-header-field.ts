import type { IPythonImport } from './i-python-import.js';

/**
 * A page field read from a response header rather than the body (`from_header`), which the page's
 * `build` classmethod sets from the response.
 */
export interface IPythonPageHeaderField {
  /**
   * The page field's wire name, as the body's keys are spelled (`next`): the key `build` sets, which
   * an aliased field is filled from.
   */
  wireName: string;
  /** The response header it is read from, as configured (`Link`). */
  headerName: string;
  /**
   * The runtime helper the header's text is coerced through (`maybe_coerce_integer`), or `null` for a
   * string, which is set as sent.
   */
  coercion: IPythonImport | null;
}
