import { ImageKind } from '@stainlex/status';

import type { IImageField, IImageSlot } from '../interfaces/i-image-slot.js';
import { linkedPageWords } from './linked-page-words.constant.js';
import { settingsWords } from './settings-words.constant.js';

const { images: words } = settingsWords;

const logoKinds = [ImageKind.png, ImageKind.jpeg, ImageKind.webp];
const logoAccept = '.png,.jpg,.jpeg,.webp';

/** All kinds the public store takes. */
const allKinds = { kinds: Object.values(ImageKind), accept: `${logoAccept},.ico` };

/** The logo of one listed status page. It is shown small, so an icon will do. */
export const linkedLogoField: IImageField = {
  keyName: 'logoKey',
  fileName: 'logoFile',
  removeName: 'removeLogo',
  label: linkedPageWords.one.logo,
  hint: linkedPageWords.one.logoHint,
  ...allKinds,
};

/** The images of the page, in the order of their fields (F50, look guide §11). */
export const imageSlots: readonly IImageSlot[] = [
  {
    keyName: 'logoKey',
    fileName: 'logoFile',
    removeName: 'removeLogo',
    label: words.logo,
    hint: words.logoHint,
    kinds: logoKinds,
    accept: logoAccept,
  },
  {
    keyName: 'darkLogoKey',
    fileName: 'darkLogoFile',
    removeName: 'removeDarkLogo',
    label: words.darkLogo,
    hint: words.darkLogoHint,
    kinds: logoKinds,
    accept: logoAccept,
  },
  {
    keyName: 'faviconKey',
    fileName: 'faviconFile',
    removeName: 'removeFavicon',
    label: words.icon,
    hint: words.iconHint,
    ...allKinds,
  },
];
