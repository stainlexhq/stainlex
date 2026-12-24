import type { ISkippedMember } from '@stainlex/core';

/**
 * One member `build --skip-unsupported` left out, as `--format json` lists it under `skipped`
 * (design v1 §4.4, ruling Q5 (a); task 1313).
 */
export interface IJsonSkippedMember extends Pick<ISkippedMember, 'target' | 'kind'> {
  /** The member as the Warning names it: a method's `pets.retrieve`, a model's `Pet`. */
  member: string;
}
