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
  /** For ids and for spreading times only. It never makes a secret, which needs a cryptographic source. */
  random: IRandom;
}
