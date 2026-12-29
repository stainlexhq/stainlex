/** What a page for somebody who is not signed in can have beside its content. */
export interface IDoorOptions {
  /** The name of the status page; "Status page" before it has one. */
  pageName?: string | undefined;
  /** An address the page leads on to by itself, at once. Give the reader a link to it as well. */
  nextAddress?: string;
  /** Whether the admin's script has something to do on it. */
  hasScript?: boolean;
}
