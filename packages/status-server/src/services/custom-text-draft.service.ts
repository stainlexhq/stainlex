import { type IPublishTarget, resolvePublishHeaders, toAssetKey } from '@stainlex/status';

import type { CustomTexts } from '../interfaces/i-custom-texts.js';

/** The key of a kept draft, and of nothing else in the store. */
const draftKeyPattern = /^assets\/[\da-f]{32}\.json$/;

/**
 * Keeps a team's own CSS and HTML between the form and the frame of its preview, where they are not saved yet (F50, D263). They are too long
 * for the frame's address.
 *
 * @remarks
 * They go where an image goes that was chosen and not saved: into the public store, at the hash of their content. Nothing names
 * them there, and the publisher deletes them after a day.
 */
export class CustomTextDraftService {
  /** @param target - the public store. */
  constructor(private readonly target: IPublishTarget) {}

  /**
   * Keeps the texts of a form.
   *
   * @param texts - the texts.
   * @returns the key to read them by; `null` when there are none. Rejects when the store fails.
   */
  async keep({
    customCss,
    customFooterHtml,
    customHeaderHtml,
  }: CustomTexts): Promise<string | null> {
    if (customCss === null && customHeaderHtml === null && customFooterHtml === null) {
      return null;
    }
    const texts: CustomTexts = { customCss, customHeaderHtml, customFooterHtml };
    const bytes = new TextEncoder().encode(JSON.stringify(texts));
    const key = await toAssetKey(bytes, 'json');
    await this.target.write(key, bytes, resolvePublishHeaders(key));
    return key;
  }

  /**
   * Reads them back.
   *
   * @param key - what {@link keep} gave, from the caller's address.
   * @returns the texts; `null` when they are gone, or the key names something else.
   */
  async read(key: string): Promise<CustomTexts | null> {
    const file = draftKeyPattern.test(key) ? await this.target.read(key) : null;
    return file === null ? null : (JSON.parse(file.text) as CustomTexts);
  }
}
