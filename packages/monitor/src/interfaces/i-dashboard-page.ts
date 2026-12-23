/**
 * One page of the dashboard site (F48 M17, appendix §C.1 dashboard output keys).
 */
export interface IDashboardPage {
  /** The page's path under `--out`: `index.html` or `checks/<check>.html`. */
  path: string;
  /** The whole page, LF-ended. */
  text: string;
}
