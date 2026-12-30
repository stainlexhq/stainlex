import type { EventKind } from '@stainlex/status';

/** An update that was published without the admin, and of which nobody was told (F50, design part 1 §5.4). */
export interface IUntoldUpdate {
  /** The update, whose id is that of its file. */
  readonly id: string;
  /** The incident or the downtime it belongs to. */
  readonly eventId: string;
  /** Its name. */
  readonly eventName: string;
  /** Which of the two it is. */
  readonly eventKind: EventKind;
  /** The time the page shows for the update, in milliseconds since 1970. */
  readonly displayAt: number;
  /** Whether people can still be told: not when a newer update has gone out since, or it is from before the end of what is over. */
  readonly isNews: boolean;
}

/** Those updates, with who would be told of them. */
export interface IUntoldUpdates {
  /** The updates, the newest first. */
  readonly updates: readonly IUntoldUpdate[];
  /** How many people would be told. */
  readonly peopleCount: number;
}
