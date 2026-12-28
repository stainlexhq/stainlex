/** One scenario argument and the flag the CLI takes it as (M8 design appendix 1 §E, M10 817). */
export interface ICliFlagEntry {
  /** The scenario argument, by its wire name, such as `limit`. */
  argument: string;
  /** The flag it is passed as, such as `--limit`. */
  flag: string;
  /** Whether its value is sent in the request body, or is that body. */
  isInBody: boolean;
  /** Whether its value is the whole body, rather than one field of it. */
  isWholeBody: boolean;
  /** Whether its value names a file to send. */
  isFile: boolean;
}
