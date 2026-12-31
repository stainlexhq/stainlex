import { joinWords } from '../constants/import-report-words.constant.js';
import { importRules } from '../constants/import-rules.constant.js';
import { importScreenWords as words } from '../constants/import-screen-words.constant.js';
import { importSourceWords } from '../constants/import-source-words.constant.js';
import { ImportOutcome } from '../enums/import-outcome.enum.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import type { IImportLineGroups, IImportReportLine } from '../interfaces/i-import-report.js';
import type { IImportResult } from '../interfaces/i-import-run.js';
import type { IGroupedProblem, IImportProblem } from '../interfaces/i-import-writing.js';
import { renderIcon } from './admin-icon.function.js';
import { readImportSource } from './import-source.function.js';
import { renderPanel } from './incident-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Sorts the lines of a report, without what the account has none of. The screen and the command show the same groups.
 *
 * @param lines - the lines.
 * @returns the groups.
 */
export function groupImportLines(lines: readonly IImportReportLine[]): IImportLineGroups {
  const present = lines.filter(({ count }) => count !== 0);
  const isNever = ({ count, outcome }: IImportReportLine): boolean =>
    count === null && outcome !== ImportOutcome.carried;
  const listThose = (outcome: ImportOutcome): IImportReportLine[] =>
    present.filter((line) => line.outcome === outcome && !isNever(line));
  return {
    carried: listThose(ImportOutcome.carried),
    waiting: listThose(ImportOutcome.waiting),
    left: listThose(ImportOutcome.left),
    never: present.filter(isNever),
  };
}

/** @returns the names of a line in a few words, such as `Batch exports, Search and 3 more`. */
export function describeNames({ names, unnamedCount }: IImportReportLine): string {
  const rest = unnamedCount === 0 ? [] : [words.unnamed(unnamedCount)];
  return joinWords([...names, ...rest]);
}

/** @returns one thing: what it is, the first of them by name, what becomes of it, and a mark. */
function renderLine(line: IImportReportLine, mark: SafeHtml | string): SafeHtml {
  const { names, text, title } = line;
  const named = names.length === 0 ? '' : safeHtml`<p>${describeNames(line)}</p>`;
  const told = text === '' ? '' : safeHtml`<p>${text}</p>`;
  return safeHtml`<li class="row-long"><div><span class="row-title">${title}</span>${named}${told}</div>${mark}</li>
`;
}

/** @returns a panel with some lines; nothing without any. */
function renderLinePanel(title: string, lines: readonly IImportReportLine[]): SafeHtml | string {
  if (lines.length === 0) return '';
  const rows = lines.map((line) => renderLine(line, ''));
  return renderPanel(title, safeHtml`<ul class="rows">${rows}</ul>`);
}

/** @returns some lines folded away, with their number. In one fold some may wait for a later release and some not. */
function renderFold(title: string, lines: readonly IImportReportLine[]): SafeHtml {
  const mark = safeHtml`<span class="state state-scheduled">${renderIcon('scheduled')}${words.later}</span>`;
  const rows = lines.map((line) => renderLine(line, line.release === null ? '' : mark));
  return safeHtml`<details class="panel form-fold"><summary class="panel-header"><h2 class="panel-title">${title}</h2><span class="fold-end">${words.neverCount(lines.length)}${renderIcon('chevron')}</span></summary>
<ul class="rows">${rows}</ul></details>`;
}

/**
 * Draws the lines of a report.
 *
 * @param lines - the lines.
 * @param carriedTitle - the heading of what comes, or came, over.
 * @param source - the service it is from.
 * @returns a panel for each group that has any.
 */
export function renderImportLines(
  lines: readonly IImportReportLine[],
  carriedTitle: string,
  source: ImportSource,
): SafeHtml {
  const { carried, left, never, waiting } = groupImportLines(lines);
  return safeHtml`${renderLinePanel(carriedTitle, carried)}
${renderLinePanel(words.waiting, waiting)}
${renderLinePanel(importSourceWords[source].left, left)}
${renderFold(words.never, never)}`;
}

/**
 * Draws what an import did: the first one with everything it brought, a later one only with what is new or was refreshed.
 *
 * @param result - what it did.
 * @returns the panels.
 */
export function renderImportChanges(result: IImportResult): SafeHtml {
  const { added, isFirst, lines, refreshed } = result;
  const source = readImportSource(result);
  if (isFirst) return renderImportLines([...added, ...lines], words.done.carried, source);
  const { carried: _none, ...others } = groupImportLines(lines);
  return safeHtml`${renderLinePanel(words.done.added, added)}
${renderLinePanel(words.done.refreshed, refreshed)}
<p>${describeRest(result)}</p>
${renderFold(importSourceWords[source].done.remaining, Object.values(others).flat())}`;
}

/** @returns the one line about what a later import found as it was. */
export function describeRest({ added, refreshed }: IImportResult): string {
  const { nothingNew, unchanged } = words.done;
  return added.length + refreshed.length === 0 ? nothingNew : unchanged;
}

/**
 * Puts many problems of which the same is said into one.
 *
 * @param problems - the problems.
 * @returns them, in their order; one that stands for many has their number and the first of their names.
 */
export function groupImportProblems(
  problems: readonly IImportProblem[],
): readonly IGroupedProblem[] {
  const most = importRules.namedAtMost;
  return [...Map.groupBy(problems, ({ text }) => text)].flatMap(([text, group]) => {
    if (group.length <= most) return group.map(({ name }) => ({ name, names: '', text }));
    const names = group.slice(0, most).map(({ name }) => name);
    const all = joinWords([...names, words.unnamed(group.length - most)]);
    return [{ name: words.done.manyThings(group.length), names: all, text }];
  });
}

/** @returns what somebody has to look at after an import; nothing when there is nothing. */
export function renderImportProblems(problems: readonly IImportProblem[]): SafeHtml | string {
  if (problems.length === 0) return '';
  const rows = groupImportProblems(problems).map(({ name, names, text }) => {
    const named = names === '' ? '' : safeHtml`<p>${names}</p>`;
    return safeHtml`<li><div><span class="row-title">${name}</span>${named}<p>${text}</p></div></li>
`;
  });
  return renderPanel(words.done.problems, safeHtml`<ul class="rows">${rows}</ul>`);
}
