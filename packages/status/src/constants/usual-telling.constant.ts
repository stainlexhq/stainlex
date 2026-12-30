import type { IDowntimeTelling } from '../interfaces/i-downtime-steps.js';

/** What subscribers hear of a downtime whose maker did not say (F50, design part 2 §8.2): everything. */
export const usualTelling: IDowntimeTelling = {
  isReminding: true,
  isTellingStart: true,
  isTellingEnd: true,
};
