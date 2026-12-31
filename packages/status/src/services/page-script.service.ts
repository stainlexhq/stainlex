import { notFoundScriptText } from '../constants/not-found-script-text.constant.js';
import { pageScriptText } from '../constants/page-script-text.constant.js';
import type { IPageScript } from '../interfaces/i-page-script.js';

/**
 * Gives the scripts of the public page (F50, design part 1 §5.2), each named by its hash, so that browsers may keep it for a
 * year.
 *
 * @remarks
 * The page works in full without them. What the page's HTML carries for them is in the design appendix, §E.
 */
export class PageScriptService {
  /** @returns the script that keeps an open page up to date, whose key the page's `<script>` names. */
  createPageScript(): Promise<IPageScript> {
    return createScript(pageScriptText);
  }

  /** @returns the script of `404.html` alone, so that no other page changes with it or loads it (task 1907). */
  createNotFoundScript(): Promise<IPageScript> {
    return createScript(notFoundScriptText);
  }
}

/** @returns a script as the file to publish. */
async function createScript(text: string): Promise<IPageScript> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  // Half of the hash tells two versions apart, as for the admin's own files.
  const hash = Array.from(new Uint8Array(digest, 0, 16), (byte) =>
    byte.toString(16).padStart(2, '0'),
  );
  return { key: `assets/${hash.join('')}.js`, text };
}
