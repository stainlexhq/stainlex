/** What a page for somebody who is not signed in can have beside its content. */
export interface IDoorOptions {
  /** An address the page leads on to by itself, at once. Give the reader a link to it as well. */
  nextAddress?: string;
  /** Whether the admin's script has something to do on it. */
  hasScript?: boolean;
  /** Whether its content needs the width of a screen of the admin. */
  isWide?: boolean;
}
