/** What a page of the admin has beside its title and its body. */
export interface IDocumentOptions {
  /** Where the browser goes on to by itself. */
  nextAddress?: string;
  /** The address of the admin's script, on the pages that have use for it. */
  scriptPath?: string;
}
