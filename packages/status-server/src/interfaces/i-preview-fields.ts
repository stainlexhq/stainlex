import type { PageFields } from '@stainlex/status';

import type { CustomTexts } from './i-custom-texts.js';

/** The settings that change how the front page looks, as the address of a preview holds them. */
export interface IPreviewFields extends Omit<
  PageFields,
  | 'links'
  | 'description'
  | 'isHiddenFromSearch'
  | 'faviconKey'
  | 'linkedPagesTitle'
  | keyof CustomTexts
> {
  /** The words of the links. Where they lead does not matter, because links do nothing in a preview. */
  linkLabels: readonly string[];
  /** Where the team's own CSS and HTML are: `saved` for those on the page, or the key of a draft; `null` without any. */
  customTextKey: string | null;
}
