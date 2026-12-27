import type { IStainlexKeySet } from '../interfaces/i-stainlex-key-set.js';
import { target } from './target-schema-fragments.constant.js';

/**
 * The docs site's one stainlex-only key (F45, M20 D226): `targets.docs` turns the site on.
 *
 * @remarks
 * It takes only the keys every target shares, which their own features honour under `targets.*`. The
 * site's title, theme and sidebar stay in the user's `astro.config.mjs`, so they have no key here.
 */
export const docsStainlexKeySet: IStainlexKeySet = {
  feature: 'F45',
  keys: [
    {
      keyPattern: 'targets.docs',
      schema: target('The docs site: an Astro project with the API reference (F45).', {}),
      isHonoured: true,
    },
  ],
};
