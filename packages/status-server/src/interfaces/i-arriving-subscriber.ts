import type { IStatusStatement, ISubscriber, SubscriberState } from '@stainlex/status';

import type { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';

/** Somebody from another list, as they would be here (F50, design part 3 §13). The token of their links is made when they are written. */
export interface IArrivingSubscriber extends Omit<ISubscriber, 'linkToken'> {
  /** Whether they may never have been asked. Whoever is, and was asked here without saying yes, does not come over. */
  isDoubtful: boolean;
}

/** How many people of a list became what. */
export type SubscriberArrivalCounts = Record<SubscriberArrival, number>;

/** The page that people come to, as far as their addresses need it. */
export interface IArrivalPage {
  id: string;
  /** The key of the hashes of addresses. */
  suppressionKey: string;
}

/** One pass over a list. */
export interface IArrivalRun {
  /** The page; `null` before the set-up, when nobody can be here yet. */
  page: IArrivalPage | null;
  /** Whether people are written, or only counted. */
  isWritten: boolean;
  /** The hashes of everybody an earlier import had asked. */
  askedHashes: ReadonlySet<string>;
  /** The components that are archived, and the groups that have no other: nobody hears of them, and nobody is asked about them. */
  archivedIds: ReadonlySet<string>;
  /** The group of each component, archived ones too; `null` for a component by itself. */
  groupIds: ReadonlyMap<string, string | null>;
  /** The hashes that came by, each with its channel: all that a pass remembers of a person. */
  seenHashes: Set<string>;
  /** How many became what so far. */
  counts: SubscriberArrivalCounts;
  /** How many of those who are new have nothing left of what they chose, and hear of nothing until they choose anew. */
  choiceGoneCount: number;
}

/** What the database knows of an address. */
export interface IKnownArrivalRow {
  /** The subscriber who has it; `null` for nobody. */
  id: string | null;
  state: SubscriberState | null;
  isWholePage: 0 | 1 | null;
  /** Whether they confirmed or chose here themselves. */
  isOwn: 0 | 1;
  isLeft: 0 | 1;
  /** Which service brought them, when their proof says so. */
  importSource: string | null;
}

/** Somebody of a list, with what is known of them. */
export interface IKnownArrival {
  person: IArrivingSubscriber;
  addressHash: string;
  known: IKnownArrivalRow;
}

/** What becomes of some people once it is known what an earlier import wrote of them. */
export interface IMergedArrivals {
  outcomes: readonly SubscriberArrival[];
  /** Notes what is written, for the same transaction. */
  notes: readonly IStatusStatement[];
}
