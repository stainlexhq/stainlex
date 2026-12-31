/** A script of the public page as a file of the store (F50, design appendix §E). */
export interface IPageScript {
  /** Its key, named by the hash of its text, such as `assets/<hash>.js`. */
  key: string;
  /** Its text. */
  text: string;
}
