/** How publishing goes, as the tick notes it (F50, design appendix §A, table `publication`). */
export interface IPublicationRow {
  /** When the page was published last; `null` when it never was. */
  readonly publishedAt: number | null;
  /** Since when publishing fails; `null` while it works. */
  readonly failingSince: number | null;
  /** What went wrong the last time. It can name the public store, so only an owner reads it. */
  readonly lastError: string | null;
  /** How many files in `emergency/` are not from stainlex. */
  readonly strayFileCount: number;
}
