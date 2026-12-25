import { stainlexKeySets } from './stainlex-key-sets.constant.js';

/**
 * The key patterns of every stainlex key set whose key is honoured, appended to the Stainless list in
 * `honoured-keys.constant.ts`. A key that is registered but not honoured raises `Config/NotYetHonoured`.
 */
export const stainlexHonouredKeys: readonly string[] = stainlexKeySets.flatMap(({ keys }) =>
  keys.filter(({ isHonoured }) => isHonoured).map(({ keyPattern }) => keyPattern),
);
