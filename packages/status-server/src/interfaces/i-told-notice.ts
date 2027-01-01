import type { NoticeCounts, NoticeKind } from '@stainlex/status';

/** What became of telling people of one update, or of one reminder (F50, SP-39). */
export interface IToldNotice {
  /** The update's id; for a reminder, its own due time. */
  readonly occasion: string;
  /** What it says. */
  readonly kind: NoticeKind;
  /** When its cause was saved, in milliseconds since 1970. */
  readonly createdAt: number;
  /** Whether it is over, so that no count changes any more. */
  readonly isFinished: boolean;
  /** Whether its messages were made. Before that nobody can be counted. */
  readonly isReleased: boolean;
  /** Whether a newer update took its place before anybody was told. */
  readonly isOvertaken: boolean;
  /** How many people are in each state. Whoever gets a newer update instead counts as `replaced` from then on. */
  readonly counts: NoticeCounts;
}
