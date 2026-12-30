import { statusAdminWords } from '../constants/status-admin-words.constant.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';

/**
 * Reads `--tell`.
 *
 * @param typed - the value; `undefined` when it was left out.
 * @returns whether subscribers are to be told; `undefined` leaves it to the admin.
 * @throws {StatusCommandRefusedException} for another word than `everyone` and `none`.
 */
export function readTell(typed: string | undefined): boolean | undefined {
  if (typed === undefined) return undefined;
  const isTold = new Map([
    ['everyone', true],
    ['none', false],
  ]).get(typed.trim().toLowerCase());
  if (isTold !== undefined) return isTold;
  throw new StatusCommandRefusedException(statusAdminWords.refusals.tellUnknown);
}
