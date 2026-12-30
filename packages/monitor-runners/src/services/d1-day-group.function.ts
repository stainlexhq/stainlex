import { parseCheckDayText, type ICheckDay, type ICheckDayRead } from '@stainlex/monitor';

import {
  d1DayGroupMaxChecks,
  d1SummaryChunkMaxBytes,
} from '../constants/d1-statements.constant.js';
import type { ID1DayRow } from '../interfaces/i-d1-day-row.js';

const encoder = new TextEncoder();

/** Where a group's checks begin; all before it is the header. */
const checksKey = '"checks":{';

/** Closes the checks and the group. */
const closingBraces = '}}';

/** The header of a day's first group: everything but the checks, which come last. */
function toHeaderText({ checks: _checks, ...header }: ICheckDay): string {
  return `${JSON.stringify(header).slice(0, -1)},${checksKey}`;
}

/**
 * The header of a day's first group row, which changes with every write of the day as it names the newest run and its
 * write: the day's revision in D1.
 *
 * @param document - the row's text.
 * @returns the text up to its first check; most of the text when it is not a group, so that the row can be replaced.
 */
export function readHeaderText(document: string): string {
  const checksAt = document.indexOf(checksKey);
  return checksAt === -1 ? document.slice(0, 1000) : document.slice(0, checksAt + checksKey.length);
}

/** How many bytes a text takes in UTF-8. */
const countBytes = (text: string): number => encoder.encode(text).length;

/**
 * Splits a day into the rows D1 keeps (F50, appendix 2 §G): the checks in name order, a row closed at
 * `d1DayGroupMaxChecks` checks or `d1SummaryChunkMaxBytes` UTF-8 bytes.
 *
 * @param day - the day, its checks sorted by name.
 * @returns each row's text, at least one, each a day of its own; the first also holds the day's header.
 */
export function splitCheckDay(day: ICheckDay): string[] {
  const header = toHeaderText(day);
  const plainHeader = toHeaderText({
    schemaVersion: day.schemaVersion,
    countedRuns: [],
    checks: {},
  });
  const groups: string[][] = [[]];
  let bytes = 0;
  for (const [name, figures] of Object.entries(day.checks)) {
    const entry = `${JSON.stringify(name)}:${JSON.stringify(figures)}`;
    // One byte more for the comma after it.
    const entryBytes = countBytes(entry) + 1;
    const isFull =
      groups.at(-1)?.length === d1DayGroupMaxChecks ||
      countBytes(header) + bytes + entryBytes + closingBraces.length > d1SummaryChunkMaxBytes;
    if (isFull) {
      groups.push([]);
      bytes = 0;
    }
    groups.at(-1)?.push(entry);
    bytes += entryBytes;
  }
  return groups.map(
    (entries, index) => `${index === 0 ? header : plainHeader}${entries.join(',')}${closingBraces}`,
  );
}

/**
 * Joins the rows of one day into the day the file store would read.
 *
 * @param date - the UTC day.
 * @param rows - its rows, in group order.
 * @returns the day with its revision; `null` with the problem when a row is missing or cannot be read.
 */
export function joinCheckDay(date: string, rows: readonly ID1DayRow[]): ICheckDayRead {
  const revision = readHeaderText(rows[0]?.document ?? '');
  const groups = rows.map(({ document }) => parseCheckDayText(document, date, revision));
  const unreadable = groups.find(({ day }) => day === null);
  if (unreadable !== undefined) {
    return unreadable;
  }
  const [first, ...rest] = groups.flatMap(({ day }) => (day === null ? [] : [day]));
  if (first === undefined || rows.some(({ groupIndex }, index) => groupIndex !== index)) {
    const problem = 'a group of its checks is missing';
    return { date, day: null, problem, revision, isAccessFailure: false };
  }
  const checks = Object.fromEntries([first, ...rest].flatMap((day) => Object.entries(day.checks)));
  return { date, day: { ...first, checks }, problem: null, revision, isAccessFailure: false };
}
