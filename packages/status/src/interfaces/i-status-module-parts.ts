import type { IClock, IRandom } from '@stainlex/writer-kit';

/**
 * Everything `createStatusModule` is built from (F50, design part 1 §3): the ports core binds to their adapters.
 *
 * @remarks
 * The store and the publish target join when their first service lands.
 */
export interface IStatusModuleParts {
  /** The only source of the current time. */
  clock: IClock;
  /** The only source of randomness; ids are made from it. */
  random: IRandom;
}
