import type { PageFields } from '@stainlex/status';

/** The settings that change how the front page looks, as the address of a preview holds them. */
export interface IPreviewFields extends Omit<
  PageFields,
  'links' | 'description' | 'isHiddenFromSearch' | 'faviconKey'
> {
  /** The words of the links. Where they lead does not matter, because links do nothing in a preview. */
  linkLabels: readonly string[];
}
