/** One file of the admin itself, held in memory (F50, design appendix §D). */
export interface IAdminAsset {
  /** Where it is served, such as `/assets/<hash>.css`. */
  path: string;
  /** Its `Content-Type`. */
  mediaType: string;
  /** Its bytes. */
  body: Uint8Array<ArrayBuffer>;
}
