import type { SignalState } from '../enums/signal-state.enum.js';

/** What the checks say about a component, as it is kept from one minute to the next (F50, appendix §A, table `signal`). */
export interface ISignal {
  /** The state. */
  state: SignalState;
  /** The first failure of the outage, in milliseconds since 1970; `null` when there is none. */
  failingSince: number | null;
  /** Since when every check passes: after an outage, or after a silence. `null` when they do not, or that is not known. */
  passingSince: number | null;
}
