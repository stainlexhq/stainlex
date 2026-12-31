import type { SubscriberChannel } from '@stainlex/status';

import type { MissingDoubt } from '../enums/missing-doubt.enum.js';

/** Somebody who left there and has not come back, by what the database has of them here. */
export interface ILeaver {
  channel: SubscriberChannel;
  addressHash: string;
}

/** Why nobody is taken out. */
export interface IMissingDoubt {
  reason: MissingDoubt;
  /** How many are here by an import from that very page. */
  broughtCount: number;
  /** How many of them are not in its list; 0 when nobody can tell. */
  missingCount: number;
}

/** What an import does about those who are missing. */
export interface IMissingOutcome {
  /** How many are taken out, or would be. */
  takenOutCount: number;
  /** Why nobody is; `null` when nothing speaks against it. */
  doubt: IMissingDoubt | null;
}
