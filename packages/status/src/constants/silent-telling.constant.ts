import type { IDowntimeTelling } from '../interfaces/i-downtime-steps.js';

/**
 * What subscribers hear of downtime that comes from another page or back from the public one (F50, design part 3 §13 and §16.2):
 * nothing, until somebody switches it on here. Nobody can tell what they were told already.
 */
export const silentTelling: IDowntimeTelling = {
  isReminding: false,
  isTellingStart: false,
  isTellingEnd: false,
};
