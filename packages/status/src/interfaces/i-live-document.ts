/**
 * `live.json` (F50, design appendix §F): written at the end of every pass, once a minute, so that an open page can tell
 * whether it is the newest one and whether anybody still looks after it.
 */
export interface ILiveDocument {
  /** The serial number of the published pages. It only rises. */
  serial: number;
  /** When the writer last confirmed the page, in UTC, such as `2026-12-29T14:44:00.000Z`. */
  checkedAt: string;
  /** Who wrote it: the admin, or a person with the CLI while there is no admin. */
  writer: 'admin' | 'cli';
}
