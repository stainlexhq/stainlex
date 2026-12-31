import type { IDowntimeTelling } from '@stainlex/status/preview';

import type { ITellOffer } from './i-tell-offer.js';

/** What a form says of telling people of planned downtime. */
export interface IDowntimeTellPlan {
  /** The planned start, in milliseconds since 1970; `null` while it cannot be read. */
  readonly startMs: number | null;
  /** Now. */
  readonly nowMs: number;
  /** Whether the downtime is not on the page yet. */
  readonly isNew: boolean;
  /** Whether people are told now, or of a new message. */
  readonly isTelling: boolean;
  /** Whether the form has something that people can be told of at once: a new message, or a component that joins. */
  readonly hasNews: boolean;
  /** When people were last told of the downtime, in milliseconds since 1970; `null` when they never were. */
  readonly newsMs: number | null;
  /** How many people are told later, when they are not as many as now: whoever follows a component that leaves is told of that alone. */
  readonly laterCount?: number;
  /** What they are told later. */
  readonly telling: IDowntimeTelling;
}

/** What people can be told of when the form of a downtime is saved. */
export interface IDowntimeNewsParts {
  /** The message. */
  readonly message: string;
  /** The ids of the components. */
  readonly componentIds: readonly string[];
}

/** What saving the form of a downtime has to tell, and for whom. */
export interface IDowntimeNews {
  /** Whether there is a new message, or a component that joins. */
  readonly hasNews: boolean;
  /** The ids of the components whose followers hear of it. */
  readonly componentIds: readonly string[];
}

/** What the screen says of telling people of planned downtime. An empty text stands for nothing to say. */
export interface IDowntimeTold {
  /** The one sentence under the form. */
  readonly sentence: string;
  /** Who is told now. */
  readonly now: string;
  /** Who is reminded one hour before. */
  readonly before: string;
  /** That they are told of the start. */
  readonly start: string;
  /** That they are told of the end. */
  readonly end: string;
}

/** Whom each button of one press on the screen of a downtime tells. */
export interface ITapTelling {
  /** How it stands. */
  readonly offer: ITellOffer;
  /** When people were last told of the downtime, in milliseconds since 1970; `null` when they never were. */
  readonly newsMs: number | null;
  /** Whether "Start now" tells people. */
  readonly isStartTold: boolean;
  /** Whether "Finish now" does. */
  readonly isFinishTold: boolean;
  /** Whether more time does: when people have heard of the downtime. */
  readonly isExtendTold: boolean;
  /** Whether a cancellation does: when people have heard of the downtime. */
  readonly isCancelTold: boolean;
}
