import { ImageKind } from '@stainlex/status';

import type { IImageSlot } from '../interfaces/i-image-slot.js';
import { settingsWords } from './settings-words.constant.js';

const { images: words } = settingsWords;

const logoKinds = [ImageKind.png, ImageKind.jpeg, ImageKind.webp];
const logoAccept = '.png,.jpg,.jpeg,.webp';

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
    kinds: Object.values(ImageKind),
    accept: `${logoAccept},.ico`,
  },
];
