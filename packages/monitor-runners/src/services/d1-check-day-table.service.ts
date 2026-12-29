import type { ICheckDay, ICheckDayRead, IMonitorStateWriteOutcome } from '@stainlex/monitor';

import { d1DayStatements, d1DayTableSql } from '../constants/d1-statements.constant.js';
import type { ID1Database } from '../interfaces/i-d1-database.js';
import type { ID1DayRow } from '../interfaces/i-d1-day-row.js';
import { joinCheckDay, readHeaderText, splitCheckDay } from './d1-day-group.function.js';

/** What to do about a database made before F50. */
const missingTableProblem =
  'this D1 database has no table for the daily files. Create it once with ' +
  `wrangler d1 execute <database> --remote --command "${d1DayTableSql}" ` +
  'where <database> is the database_name in wrangler.toml';

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : 'D1 could not be used';

/** Whether D1 refused a statement because the database has no `_stainlex_monitor_day`. */
const isTableMissing = (error: unknown): boolean =>
  /no such table: (main\.)?_stainlex_monitor_day/u.test(describeError(error));

/**
 * The daily figures in D1 (F50, appendix 2 §G), behind the D1 run history store: the rows of a day are replaced
 * together, and only while the day is as it was read.
 */
export class D1CheckDayTableService {
  /** @param database - the Worker's D1 binding. */
  constructor(private readonly database: ID1Database) {}

  /**
   * Reads one location's day.
   *
   * @param location - the location.
   * @param date - the UTC day.
   * @returns the day; `isUnsupported` with the command to run when the database lacks the table.
   */
  async readDay(location: string, date: string): Promise<ICheckDayRead> {
    const [read] = await this.readDays(location, date, date);
    return read ?? { date, day: null, problem: null, revision: null, isAccessFailure: false };
  }

  /**
   * Reads one location's days in one query.
   *
   * @param location - the location.
   * @param firstDate - the oldest day.
   * @param lastDate - the newest day.
   * @returns one read per stored day, oldest first; one with the problem when D1 cannot be read or lacks the table.
   */
  async readDays(location: string, firstDate: string, lastDate: string): Promise<ICheckDayRead[]> {
    try {
      const { results } = await this.database
        .prepare(d1DayStatements.readDays)
        .bind(location, firstDate, lastDate)
        .all<ID1DayRow>();
      const rowsByDate = Map.groupBy(results, ({ day }) => day);
      return [...rowsByDate].map(([date, rows]) => joinCheckDay(date, rows));
    } catch (error) {
      const failure = { date: firstDate, day: null, revision: null, isAccessFailure: true };
      return isTableMissing(error)
        ? [{ ...failure, problem: missingTableProblem, isUnsupported: true }]
        : [{ ...failure, problem: describeError(error) }];
    }
  }

  /**
   * Replaces every row of one location's day in one batch.
   *
   * @param location - the location.
   * @param date - the UTC day.
   * @param day - the day to keep.
   * @param revision - the revision read, or `null` when the day was missing.
   * @returns written, with the new revision; else `isConflict` when the day changed, or the problem.
   */
  async writeDay(
    location: string,
    date: string,
    day: ICheckDay,
    revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    const groups = splitCheckDay(day);
    const headerRead = revision ?? '';
    const replaceGroup = this.database.prepare(d1DayStatements.replaceGroup);
    try {
      const results = await this.database.batch([
        this.database
          .prepare(d1DayStatements.deleteGroupsFrom)
          .bind(location, date, groups.length, headerRead),
        ...groups
          .map((group, index) => replaceGroup.bind(location, date, index, group, headerRead))
          .reverse(),
      ]);
      return results.at(-1)?.meta.changes === 0
        ? { isWritten: false, problem: 'the day changed since it was read', isConflict: true }
        : {
            isWritten: true,
            problem: null,
            isConflict: false,
            revision: readHeaderText(groups[0] ?? ''),
          };
    } catch (error) {
      return { isWritten: false, problem: describeError(error), isConflict: false };
    }
  }

  /**
   * Deletes one location's old days; does nothing in a database without the table.
   *
   * @param location - the location.
   * @param before - the oldest UTC day kept.
   */
  async deleteDaysBefore(location: string, before: string): Promise<void> {
    try {
      await this.database.prepare(d1DayStatements.deleteDaysBefore).bind(location, before).run();
    } catch (error) {
      if (!isTableMissing(error)) {
        throw error;
      }
    }
  }
}
