import type { ICheckDay } from '../interfaces/i-check-day.js';

/** The version of the daily file's format this stainlex writes and reads (F50, appendix 2 §G). */
export const checkDaySchemaVersion = 1;

/** Whole UTC days of daily files kept, today included, whatever `history.keepDays` says (F50, appendix 2 §G). */
export const checkDaysKept = 400;

/** How many of the newest runs a daily file names, so that a run which writes again replaces what it counted. */
export const checkDayCountedRunsKept = 20;

/** How often a run tries to write a daily file that another run keeps changing, before it gives up. */
export const checkDayWriteAttempts = 5;

/** A day that has counted nothing. */
export const emptyCheckDay: ICheckDay = { schemaVersion: 1, countedRuns: [], checks: {} };
