/**
 * Where a finding about a Fern annotation points: the extension and the spec object that carries it.
 */
export interface IFernAnnotationSite {
  /** The extension, such as `x-fern-pagination`. */
  extension: string;
  /** The JSON pointer of the object that carries it. */
  pointer: string;
}
