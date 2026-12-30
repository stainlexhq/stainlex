/** Where a page finds the files it loads (F50, design appendix §E). */
export interface IPageAssetKeys {
  /** The stylesheet's key. */
  styleKey: string;
  /** The key of the team's own stylesheet; `null` when they have none. */
  customStyleKey: string | null;
  /** The key of the icon in the browser's tab. */
  iconKey: string;
  /** The key of the script; `null` for a page without one, which works in full. */
  scriptKey: string | null;
  /**
   * Whether the keys, those of the logos included, are `data:` addresses that hold the files whole. Such a page is a preview:
   * it loads nothing, and its links lead nowhere.
   */
  isInline?: boolean;
}
