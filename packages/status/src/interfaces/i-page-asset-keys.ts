/** Where a page finds the files it loads (F50, design appendix §E). */
export interface IPageAssetKeys {
  /** The stylesheet's key. */
  styleKey: string;
  /** The key of the icon in the browser's tab. */
  iconKey: string;
  /** The key of the script; `null` for a page without one, which works in full. */
  scriptKey: string | null;
}
