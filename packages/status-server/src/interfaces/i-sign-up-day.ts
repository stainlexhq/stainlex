import type { IRequestRate } from './i-request-rate.js';

/** The count of the sign-ups of a day, as the sender of the emails looks at it (F50, design part 2 §10.1). */
export interface ISignUpDay {
  /** The key of the count in `rateCount`, as `toRateBucket` makes it. */
  bucket: Promise<string>;
  /** How many may sign up, as `toSignUpDayRate` says. */
  rate: IRequestRate;
}
