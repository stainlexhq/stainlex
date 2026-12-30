import type { IRequestLimits } from '../interfaces/i-request-limits.js';

/** The limits of every request (F50, design part 3 §15): 256 KB, and seconds rather than minutes. */
export const requestLimits: IRequestLimits = {
  maxBodyBytes: 256 * 1024,
  bodyTimeoutMs: 10_000,
  answerTimeoutMs: 20_000,
};
