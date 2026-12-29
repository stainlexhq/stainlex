/** The flags of `stainlex status preview`, as commander parses them (F50, design appendix §C). */
export interface IStatusPreviewCommandOptions {
  /** `--out`: the folder the page is written to. */
  out: string;
  /** `--state`: the status database. */
  state: string;
}
