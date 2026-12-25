/** One scenario argument and the flag the CLI takes it as (M8 design appendix 1 §E, M10 817). */
export interface ICliFlagEntry {
  /** The dotted scenario argument, such as `params.limit`. */
  argument: string;
  /** The flag it is passed as, such as `--limit`. */
  flag: string;
}
