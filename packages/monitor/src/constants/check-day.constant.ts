import type { ICheckDay } from '../interfaces/i-check-day.js';

/** The version of the daily file's format this stainlex writes and reads (F50, appendix 2 §G). */
export const checkDaySchemaVersion = 1;

/** Whole UTC days of daily files kept, today included, whatever `history.keepDays` says (F50, appendix 2 §G). */
export const checkDaysKept = 400;

/** How many of the newest runs a daily file names, so that a run which writes again replaces what it counted. */
export const checkDayCountedRunsKept = 20;

/**
 * How often a run tries to write a daily file that other runs keep changing, before it gives up: each try that fails is
 * one that another run made, so this is room for many more runs at once than a location has.
 */
export const checkDayWriteAttempts = 20;

/**
 * How many of the days a summary still holds a run moves into daily files beside its own (F50, appendix 2 §G): each is a
 * read and a write, and a Worker may make only so many calls a run.
 */
export const summaryDaysMovedPerRun = 10;

/** A day that has counted nothing. */
export const emptyCheckDay: ICheckDay = { schemaVersion: 1, countedRuns: [], checks: {} };
