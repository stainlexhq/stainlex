import { joinWords } from '../constants/import-report-words.constant.js';
import { importScreenWords as words } from '../constants/import-screen-words.constant.js';
import { ImportOutcome } from '../enums/import-outcome.enum.js';
import type { IImportLineGroups, IImportReportLine } from '../interfaces/i-import-report.js';
import type { IImportProblem } from '../interfaces/i-import-writing.js';
import { renderIcon } from './admin-icon.function.js';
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
  return safeHtml`<li class="row-long"><div><span class="row-title">${title}</span>${named}<p>${text}</p></div>${mark}</li>
`;
}

/** @returns a panel with some lines; nothing without any. */
function renderLinePanel(title: string, lines: readonly IImportReportLine[]): SafeHtml | string {
  if (lines.length === 0) return '';
  const rows = lines.map((line) => renderLine(line, ''));
  return renderPanel(title, safeHtml`<ul class="rows">${rows}</ul>`);
}

/** @returns what no import can bring, folded away. Only here some lines wait for a later release and some do not. */
function renderNever(lines: readonly IImportReportLine[]): SafeHtml {
  const mark = safeHtml`<span class="state state-scheduled">${renderIcon('scheduled')}${words.later}</span>`;
  const rows = lines.map((line) => renderLine(line, line.release === null ? '' : mark));
  return safeHtml`<details class="panel form-fold"><summary class="panel-header"><h2 class="panel-title">${words.never}</h2><span class="fold-end">${words.neverCount(lines.length)}${renderIcon('chevron')}</span></summary>
<ul class="rows">${rows}</ul></details>`;
}

/**
 * Draws the lines of a report.
 *
 * @param lines - the lines.
 * @param carriedTitle - the heading of what comes, or came, over.
 * @returns a panel for each group that has any.
 */
export function renderImportLines(
  lines: readonly IImportReportLine[],
  carriedTitle: string,
): SafeHtml {
  const { carried, left, never, waiting } = groupImportLines(lines);
  return safeHtml`${renderLinePanel(carriedTitle, carried)}
${renderLinePanel(words.waiting, waiting)}
${renderLinePanel(words.left, left)}
${renderNever(never)}`;
}

/** @returns what somebody has to look at after an import; nothing when there is nothing. */
export function renderImportProblems(problems: readonly IImportProblem[]): SafeHtml | string {
  if (problems.length === 0) return '';
  const rows = problems.map(
    ({ name, text }) =>
      safeHtml`<li><div><span class="row-title">${name}</span><p>${text}</p></div></li>
`,
  );
  return renderPanel(words.done.problems, safeHtml`<ul class="rows">${rows}</ul>`);
}
