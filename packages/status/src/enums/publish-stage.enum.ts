/**
 * The steps in which the files of a pass are written (F50, design part 1 §5.1): each begins when every file of the one
 * before is in the store, so that a page never names a file that is not there.
 */
export enum PublishStage {
  /** Styles, scripts and images, which are named by their hash. */
  assets = 'assets',
  /** Incident pages, the history, feeds and the files of `/api/v2`. */
  pages = 'pages',
  /** `site/<hash>.json`. */
  site = 'site',
  /** The front page and `summary.json`, which most readers open. */
  front = 'front',
}
