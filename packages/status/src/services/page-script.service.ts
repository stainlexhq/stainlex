import { pageScriptText } from '../constants/page-script-text.constant.js';
import type { IPageScript } from '../interfaces/i-page-script.js';

/**
 * Gives the script that keeps an open page up to date (F50, design part 1 §5.2).
 *
 * @remarks
 * The page works in full without it. What the page's HTML carries for it is in the design appendix, §E.
 */
export class PageScriptService {
  /**
   * Names the script by its hash, so that browsers may keep it for a year.
   *
   * @returns the file to publish, whose key the page's `<script>` names.
   */
  async createPageScript(): Promise<IPageScript> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pageScriptText));
    // Half of the hash tells two versions apart, as for the admin's own files.
    const hash = Array.from(new Uint8Array(digest, 0, 16), (byte) =>
      byte.toString(16).padStart(2, '0'),
    );
    return { key: `assets/${hash.join('')}.js`, text: pageScriptText };
  }
}
