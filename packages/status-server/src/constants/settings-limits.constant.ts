import type { IUploadLimits } from '../interfaces/i-request-limits.js';

/** The most bytes of one image (F50, design part 3 §11). */
const imageBytes = 1024 * 1024;

/** The most bytes of the form without its images, as of any other form. */
const textBytes = 256 * 1024;

/** The most characters and entries of the fields of the settings (F50, design appendix §D, screen 8). */
export const settingsLimits = {
  /** As long as a component's name. */
  name: 255,
  /** It is one line above the headline. */
  headline: 255,
  /** Search engines show the first 160 or so. */
  description: 1000,
  /** The words of a link. */
  linkLabel: 60,
  /** The address of a link. */
  linkUrl: 2000,
  /** How many links there can be. */
  links: 8,
  /** `#` and six digits, and a few spaces around them. */
  accentColour: 12,
  /** One image. */
  imageBytes,
} as const;

/** What holds for every form with images. */
const uploadLimits: Omit<IUploadLimits, 'maxBodyBytes'> = {
  bodyTimeoutMs: 25_000,
  tooLargeWords: {
    title: 'That is too large',
    text: 'An image can have 1 MB at most. Nothing was saved. Go back, choose a smaller one, and try again.',
  },
};

/** What the form with its three images may send. */
export const settingsUploadLimits: IUploadLimits = {
  ...uploadLimits,
  maxBodyBytes: 3 * imageBytes + textBytes,
};

/** What the form of one listed status page may send, with its logo. */
export const linkedLogoUploadLimits: IUploadLimits = {
  ...uploadLimits,
  maxBodyBytes: imageBytes + textBytes,
};
