/**
 * How a status reads on a monitor HTML page (design §4.11): always a word, beside a mark whose colour and shape come
 * from its class, so the status never relies on colour alone.
 */
export interface IHtmlStatusMark {
  /** The word written, such as `Passed` or `Not run`. */
  text: string;
  /** The mark's class: `pass` (a dot), `fail` (a square) or `muted` (a ring). */
  markClass: string;
}
