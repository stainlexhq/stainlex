import type { IPageFile } from './i-page-file.js';

/** The files every page of the site loads, other than its script (F50, design appendix §E). */
export interface IPageAssets {
  /** The stylesheet's key. */
  styleKey: string;
  /** The key of the team's own stylesheet; `null` when they have none. */
  customStyleKey: string | null;
  /** The key of the icon in the browser's tab: the team's own, or the first letter of its name. */
  iconKey: string;
  /** The files to publish. The team's own images are in the store already. */
  files: IPageFile[];
}
