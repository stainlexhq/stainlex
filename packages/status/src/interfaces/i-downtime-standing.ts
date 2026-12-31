import type { DowntimeStep } from '../enums/downtime-step.enum.js';
import type { IDowntime } from './i-downtime.js';
import type { ITeamReminders } from './i-team-reminders.js';

/** A downtime with all that the clock goes by (F50, design part 2 §8.2). */
export interface IDowntimeStanding {
  /** The downtime. */
  downtime: IDowntime;
  /** Whether the clock started it, and no person. */
  isStartedByClock: boolean;
  /** The names of its components whose checks fail now, in the page's order. */
  failingNames: readonly string[];
  /** What the team was told of it. */
  reminders: ITeamReminders;
  /** The same as the database has it; `null` for nothing. */
  remindersJson: string | null;
  /** When the page was last restored from a backup since the planned start; `null` when it was not. */
  restoredAt: number | null;
}

/** The step that a downtime asks for now. */
export interface IDueStep {
  /** The step. */
  step: DowntimeStep;
  /** When it was planned, in milliseconds since 1970. */
  dueAt: number;
  /** Whether it waits because checks still fail. */
  isHeld: boolean;
}
