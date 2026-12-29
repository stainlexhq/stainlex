import { type IPublishTarget, resolvePublishHeaders, toAssetKey } from '@stainlex/status';

import type { CustomTexts } from '../interfaces/i-custom-texts.js';

/** The key of a kept draft, and of nothing else in the store. */
const draftKeyPattern = /^assets\/[\da-f]{32}\.json$/;

/**
 * Keeps a team's own CSS between the form and the frame of its preview, where it is not saved yet (F50, D263). It is too long
 * for the frame's address.
 *
 * @remarks
 * It goes where an image goes that was chosen and not saved: into the public store, at the hash of its content. Nothing names
 * it, and the publisher deletes it after a day.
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
  async keep({ customCss }: CustomTexts): Promise<string | null> {
    if (customCss === null) {
      return null;
    }
    const bytes = new TextEncoder().encode(JSON.stringify({ customCss }));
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
