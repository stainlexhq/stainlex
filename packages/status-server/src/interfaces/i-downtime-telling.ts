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
  /** What they are told later. */
  readonly telling: IDowntimeTelling;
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
  /** Whether "Start now" tells people. */
  readonly isStartTold: boolean;
  /** Whether "Finish now" does. */
  readonly isFinishTold: boolean;
  /** Whether more time does: when people have heard of the downtime. */
  readonly isExtendTold: boolean;
  /** Whether a cancellation does: when people have heard of the downtime. */
  readonly isCancelTold: boolean;
}
