import type { IStatusEmailConfig } from '@stainlex/status';

import { signUpRates } from '../constants/sign-up-rates.constant.js';
import type { IRequestRate } from '../interfaces/i-request-rate.js';

/**
 * Finds how many people may sign up in a day (F50, design part 2 §10.1), so that the links to confirm leave room for the news.
 *
 * @param email - the sender of `status.yml`.
 * @returns half of what the provider takes in a day; while nobody has said how much that is, `signUpRates.pageOfTheDay`.
 */
export function toSignUpDayRate({ perDay }: Pick<IStatusEmailConfig, 'perDay'>): IRequestRate {
  const { pageOfTheDay } = signUpRates;
  return perDay === undefined
    ? pageOfTheDay
    : { ...pageOfTheDay, maxRequests: Math.max(1, Math.floor(perDay / 2)) };
}
