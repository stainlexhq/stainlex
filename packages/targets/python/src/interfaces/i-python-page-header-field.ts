/**
 * A page field read from a response header rather than the body (`from_header`), which the page's
 * `build` classmethod sets from the response.
 */
export interface IPythonPageHeaderField {
  /** The page field's Python name, as the body's keys are spelled (`next`). */
  memberName: string;
  /** The response header it is read from, as configured (`Link`). */
  headerName: string;
}
