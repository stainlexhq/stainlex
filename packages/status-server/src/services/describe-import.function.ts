import { importScreenWords as words } from '../constants/import-screen-words.constant.js';
import type { IImportReport, IImportReportLine } from '../interfaces/i-import-report.js';
import type { IImportProgress, IImportResult } from '../interfaces/i-import-run.js';
import {
  describeNames,
  describeRest,
  groupImportLines,
  groupImportProblems,
} from './import-lines.function.js';
import { listReadParts } from './import-parts.function.js';

/** @returns a heading with its lines, and an empty line; nothing without any. */
function describeGroup(title: string, rows: readonly string[]): readonly string[] {
  return rows.length === 0 ? [] : [`${title}:`, ...rows.map((row) => `  ${row}`), ''];
}

/** @returns one thing: what it is, the first of them by name, and what becomes of it. */
function describeLine(line: IImportReportLine): string {
  const names = line.names.length === 0 ? '' : ` (${describeNames(line)})`;
  return `${line.title}${names}. ${line.text}`.trimEnd();
}

/** @returns the lines of a report, in the groups of the screen. */
function describeLines(lines: readonly IImportReportLine[], carriedTitle: string): string[] {
  const { carried, left, never, waiting } = groupImportLines(lines);
  return [
    ...describeGroup(carriedTitle, carried.map(describeLine)),
    ...describeGroup(words.waiting, waiting.map(describeLine)),
    ...describeGroup(words.left, left.map(describeLine)),
    ...describeGroup(words.never, never.map(describeLine)),
  ];
}

/**
 * Writes for a terminal what the screen shows before an import (F50, task 1808): the same words in the same order.
 *
 * @param report - the report.
 * @returns the text; its last line is empty.
 */
export function describeImportReport({
  lines,
  obstacle,
  pageName,
  question,
}: IImportReport): string {
  const refusal = obstacle === null ? [] : [`${obstacle.title} ${obstacle.text}`, ''];
  const asked = question === null ? [] : [`${question.title}. ${question.text}`, ''];
  const all = describeLines(lines, words.carried);
  return [words.title(pageName), '', ...refusal, ...all, ...asked].join('\n');
}

/** @returns what an import did: the first one everything it brought, a later one only what is new or was refreshed. */
function describeChanges(result: IImportResult): readonly string[] {
  const { added, isFirst, lines, refreshed } = result;
  const { done } = words;
  if (isFirst) return describeLines([...added, ...lines], done.carried);
  const { carried: _none, ...others } = groupImportLines(lines);
  return [
    ...describeGroup(done.added, added.map(describeLine)),
    ...describeGroup(done.refreshed, refreshed.map(describeLine)),
    ...[describeRest(result), ''],
    ...describeGroup(done.remaining, Object.values(others).flat().map(describeLine)),
  ];
}

/**
 * Writes the same for what an import did.
 *
 * @param result - what it did.
 * @returns the text; its last line is empty.
 */
export function describeImportResult(result: IImportResult): string {
  const { done } = words;
  const { nextSteps: next } = done;
  const problems = groupImportProblems(result.problems).map(({ name, names, text }) =>
    names === '' ? `${name}. ${text}` : `${name} (${names}). ${text}`,
  );
  const others = result.otherPages.flatMap(({ name, url }) =>
    url === null ? [] : [`${name}, ${url}`],
  );
  return [
    ...[`${done.title(result.pageName)}. ${done.importedText}`, ''],
    ...describeGroup(done.problems, problems),
    ...describeChanges(result),
    ...describeGroup(done.next, [
      ...[`${next.look}. ${next.lookText}`, `${next.email}. ${next.emailText}`],
      ...[`${next.team}. ${next.teamText}`, `${next.again}. ${next.againText}`],
      `${next.key}. ${next.keyText}`,
    ]),
    ...describeGroup(done.others, others),
  ].join('\n');
}

/**
 * Says in one line how far a reading is.
 *
 * @param progress - what is read by now.
 * @returns the line, without a line break.
 */
export function describeImportProgress(progress: IImportProgress): string {
  const part = listReadParts(progress).find(({ state }) => state === 'now');
  const { finding, title } = words.reading;
  if (part === undefined) return `${title}: ${finding}`;
  return `${title}: ${part.name}${part.text === '' ? '' : `, ${part.text}`}`;
}
