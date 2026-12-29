import type { PageFields } from '@stainlex/status';

/** The settings that change how the front page looks, as the address of a preview holds them. */
export interface IPreviewFields extends Omit<
  PageFields,
  'links' | 'description' | 'isHiddenFromSearch' | 'faviconKey' | 'customCss'
> {
  /** The words of the links. Where they lead does not matter, because links do nothing in a preview. */
  linkLabels: readonly string[];
  /** Where the team's own CSS is: `saved` for the one on the page, or the key of a draft; `null` without one. */
  customTextKey: string | null;
}
