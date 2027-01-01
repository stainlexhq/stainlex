import type { SafeHtml } from '../services/safe-html.function.js';

/** What a page for somebody who is not signed in can have beside its content. */
export interface IDoorOptions {
  /** The heading as it is drawn, when it has more than words. */
  heading?: SafeHtml;
  /** An address the page leads on to by itself, at once. Give the reader a link to it as well. */
  nextAddress?: string;
  /** Whether the admin's script has something to do on it. */
  hasScript?: boolean;
  /** Whether its content needs the width of a screen of the admin. */
  isWide?: boolean;
}
