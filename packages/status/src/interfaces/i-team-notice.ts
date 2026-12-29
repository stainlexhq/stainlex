import type { DowntimeStep } from '../enums/downtime-step.enum.js';
import type { DraftHold } from '../enums/draft-hold.enum.js';
import type { TeamNoticeKind } from '../enums/team-notice-kind.enum.js';
import type { IDowntimeWindow } from './i-downtime-window.js';
import type { IFailingComponent } from './i-failing-component.js';
import type { ITeamReminders } from './i-team-reminders.js';

/** What every notice has. */
interface INoticeBase {
  /** The incident or the downtime it is about. */
  incidentId: string;
  /** Its title. */
  name: string;
  /** What the team was told of it before, as the database has it; `null` for nothing. */
  remindersJson: string | null;
  /** The same with this notice. */
  remindersAfter: ITeamReminders;
}

/** An incident is open for long. */
export interface IOpenIncidentNotice extends INoticeBase {
  kind: TeamNoticeKind.incidentOpen;
  /** For how long, in milliseconds. */
  openForMs: number;
  /** When readers were told something last, in milliseconds since 1970. */
  lastUpdateAt: number;
}

/** Downtime starts soon. */
export interface IDowntimeSoonNotice extends INoticeBase, IDowntimeWindow {
  kind: TeamNoticeKind.downtimeSoon;
  /** Whether it starts by itself. */
  isStartAutomatic: boolean;
}

/** Downtime goes on after its planned end, because checks still fail. */
export interface IDowntimeHeldNotice extends INoticeBase {
  kind: TeamNoticeKind.downtimeHeld;
  /** The planned end, in milliseconds since 1970. */
  scheduledUntil: number;
  /** The names of the components that fail. */
  failingNames: readonly string[];
}

/** A step that the clock took. */
export interface ITakenStep {
  /** The step. */
  step: DowntimeStep;
  /** When it was planned, in milliseconds since 1970. */
  dueAt: number;
  /** When it was put on record. */
  takenAt: number;
}

/** Steps of downtime were taken late, or nobody ever started it. */
export interface IDowntimeMissedNotice extends INoticeBase {
  kind: TeamNoticeKind.downtimeMissed;
  /** The steps, in their order. */
  steps: readonly ITakenStep[];
  /** Whether it is over without ever having been started. */
  isNeverStarted: boolean;
}

/** Steps of downtime are due and wait for the gate (F50, design part 1 §5.4). */
export interface IStepsWaitingNotice extends INoticeBase {
  kind: TeamNoticeKind.stepsWaiting;
  /** The steps, in their order. */
  steps: ReadonlyArray<Pick<ITakenStep, 'step' | 'dueAt'>>;
}

/** A draft waits for a decision. */
export interface IDraftWaitingNotice extends INoticeBase {
  kind: TeamNoticeKind.draftWaiting;
  /** Whether the team was told of it before. */
  isRepeated: boolean;
  /** When it began, in milliseconds since 1970. */
  startedAt: number;
  /** What fails. */
  failing: readonly IFailingComponent[];
  /** Why it was not published by itself; `null` when nobody has switched its components to automatic. */
  hold: DraftHold | null;
  /** The components that have used up their incidents of the day. */
  limitedNames: readonly string[];
}

/** An incident was published, opened again or resolved without a person. */
export interface IAutomaticIncidentNotice extends INoticeBase {
  kind: TeamNoticeKind.automaticIncident;
  /** When it began, in milliseconds since 1970. */
  startedAt: number;
  /** When it was resolved; `null` while it is open. */
  resolvedAt: number | null;
  /** Whether it was resolved before and is open again. */
  isReturned: boolean;
  /** What fails; empty once it is resolved. */
  failing: readonly IFailingComponent[];
}

/** A draft was withdrawn. */
export interface IDraftWithdrawnNotice extends INoticeBase {
  kind: TeamNoticeKind.draftWithdrawn;
  /** When the failure began, in milliseconds since 1970. */
  startedAt: number;
  /** When it was over. */
  endedAt: number;
}

/** All checks of an open incident pass again. */
export interface IChecksPassingNotice extends INoticeBase {
  kind: TeamNoticeKind.checksPassing;
  /** Since when, in milliseconds since 1970; `null` when that is not known. */
  passingSince: number | null;
}

/** Something the team should hear once (F50, design part 2 §6.5, §7 and §8.2). Who tells it chooses the words. */
export type TeamNotice =
  | IOpenIncidentNotice
  | IDowntimeSoonNotice
  | IDowntimeHeldNotice
  | IDowntimeMissedNotice
  | IStepsWaitingNotice
  | IDraftWaitingNotice
  | IDraftWithdrawnNotice
  | IAutomaticIncidentNotice
  | IChecksPassingNotice;
