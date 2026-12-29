/** One file of the page to publish (F50, design appendix §E). */
export interface IPageFile {
  /** Its key in the store, such as `assets/<hash>.css`. */
  key: string;
  /** Its bytes. */
  body: Uint8Array<ArrayBuffer>;
}
