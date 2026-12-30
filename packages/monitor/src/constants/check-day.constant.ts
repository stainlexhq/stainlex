import type { ICheckDay } from '../interfaces/i-check-day.js';

/** The version of the daily file's format this stainlex writes and reads (F50, appendix 2 §G). */
export const checkDaySchemaVersion = 1;

/** Whole UTC days of daily files kept, today included, whatever `history.keepDays` says (F50, appendix 2 §G). */
export const checkDaysKept = 400;

/** How many of the newest runs a daily file names, so that a run which writes again replaces what it counted. */
export const checkDayCountedRunsKept = 20;

/**
 * How often a run tries to write a daily file that other runs keep changing, before it gives up with a Warning. A try
 * fails only because another run's write landed since it read the day, so whatever the order, a run gives up only after
 * this many writes of others during one of its own. A run writes the day once in `partialWriteIntervalMs`, so 20 runs may
 * overlap at one location; the deploy templates allow one.
 */
export const checkDayWriteAttempts = 20;

/**
 * How long a run goes on waiting, in milliseconds, for a store that takes no more writes of the day for now. Such a store
 * takes one a second, so ten runs may end in the same second; the time is part of the 25 s kept for the writes at a
 * run's end (`alertsEndBeforeLimitMs`), which holds on Lambda and Cloud Run.
 */
export const checkDayWriteWaitLimitMs = 10_000;

/**
 * How many of the days a summary still holds a run moves into daily files beside its own (F50, appendix 2 §G): each is a
 * read and a write, and a Worker may make only so many calls a run.
 */
export const summaryDaysMovedPerRun = 10;

/** A day that has counted nothing. */
export const emptyCheckDay: ICheckDay = { schemaVersion: 1, countedRuns: [], checks: {} };
