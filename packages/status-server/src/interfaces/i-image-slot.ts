import type { ImageKind, PageFields } from '@stainlex/status';

/** One image that somebody can choose in a form (F50, look guide §11). */
export interface IImageField {
  /** The name of the hidden field with the key of the image chosen last. */
  keyName: string;
  /** The name of the field for the file. */
  fileName: string;
  /** The name of the box that takes the image away. */
  removeName: string;
  /** What it is called. */
  label: string;
  /** Which kinds and sizes work. */
  hint: string;
  /** The kinds it takes. */
  kinds: readonly ImageKind[];
  /** The same for the browser, which offers only these files. */
  accept: string;
}

/** One image an owner can choose for the page. */
export interface IImageSlot extends IImageField {
  /** The setting that holds its key, which is also the name of the hidden field. */
  keyName: 'logoKey' | 'darkLogoKey' | 'faviconKey';
}

/** The keys of the images among the settings. */
export type ImageKeys = Pick<PageFields, IImageSlot['keyName']>;

/** What came of one field for an image. */
export interface IImageReading {
  /** The key of the image the setting is to have; `null` for none. */
  key: string | null;
  /** What is wrong with the file that was sent. The image chosen before it stays. */
  error?: string;
}
