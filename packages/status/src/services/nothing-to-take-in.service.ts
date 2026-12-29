import type { ICatchUpGate } from '../ports/catch-up-gate.port.js';

/** The gate of a release that cannot take in changes made without the admin yet (F50, task 1742): it is always open. */
export class NothingToTakeInService implements ICatchUpGate {
  /** {@inheritDoc ICatchUpGate.isCaughtUp} */
  isCaughtUp(): Promise<boolean> {
    return Promise.resolve(true);
  }
}
