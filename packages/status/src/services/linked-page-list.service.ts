import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ILinkedPageSection } from '../interfaces/i-linked-page-section.js';
import type { ILinkedPageSummary } from '../interfaces/i-linked-page-summary.js';
import type { IPageAssetKeys } from '../interfaces/i-page-asset-keys.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { isStateKnown } from './emergency-linked-page.function.js';
import { onceOld, whileCurrent } from './known-state.function.js';
import {
  findLastRead,
  isNothingKnown,
  summariseLinkedPages,
} from './linked-page-summary.function.js';
import { isSafeLink, toPageAddress } from './page-address.function.js';
import { renderPageIcon, renderPageState } from './page-icon.function.js';
import type { PageTimeService } from './page-time.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const words = linkedPageWords.list;
const { states } = linkedPageWords;
const unknownState = states[LinkedPageState.unknown];

/** With more lines than this, groups start closed and say their sum (F50, hub design H6). */
const mostLinesShownOpen = 30;

/** What every line of one list has in common. */
interface ILineContext {
  /** The public model. */
  readonly model: ISiteModel;
  /** Whether the lines have logos: a preview loads nothing from the store. */
  readonly hasLogos: boolean;
  /** Whether no page answers, so that the time is said once for all of them. */
  readonly isTimeSaidAbove: boolean;
}

/**
 * Draws the list of other status pages with their states (F50, hub design H6).
 *
 * @remarks
 * Each state stands there twice: as it was read, and hidden as "No information", which the page's script shows once nobody
 * confirms the page any more. So a listed page never stays green when nobody knows.
 */
export class LinkedPageListService {
  /** @param time - writes days and times. */
  constructor(private readonly time: PageTimeService) {}

  /**
   * @param model - the public model.
   * @param assets - the files the page loads.
   * @returns the panel; nothing for a page without a list.
   */
  renderList(model: ISiteModel, assets: Pick<IPageAssetKeys, 'isInline'>): SafeHtml | string {
    const { linkedPages, page } = model;
    if (linkedPages.length === 0) return '';
    const summary = summariseLinkedPages(linkedPages);
    const context: ILineContext = {
      model,
      hasLogos: assets.isInline !== true,
      isTimeSaidAbove: isNothingKnown(summary) && summary.readCount > 1,
    };
    const isLong = linkedPages.length > mostLinesShownOpen;
    const sections = arrangeSections(linkedPages).map((section) =>
      this.renderSection(section, context, isLong),
    );
    const isRead = summary.readCount > 0;
    return safeHtml`<section class="panel" data-status-key="linked" aria-labelledby="linked">
<div class="panel-header"><h2 class="panel-title" id="linked">${page.linkedPagesTitle ?? words.title}</h2>${isRead ? this.renderNote(context) : ''}</div>
${sections}${isRead ? safeHtml`<p class="panel-footer">${words.repeats}</p>` : ''}</section>
`;
  }

  /** @returns how often the pages are read, or since when none could be. */
  private renderNote({ isTimeSaidAbove, model }: ILineContext): SafeHtml {
    if (!isTimeSaidAbove) {
      return safeHtml` <span class="small muted"${whileCurrent}>${words.readEachMinute}</span>`;
    }
    const lastRead = findLastRead(model.linkedPages);
    const note =
      lastRead === null
        ? words.notReadYet
        : words.notReadSince(this.time.formatPageClock(lastRead, model));
    return safeHtml` <span class="small muted">${note}</span>`;
  }

  /** @returns a group, or the lines that stand in none. */
  private renderSection(
    { before, groupName, lines }: ILinkedPageSection,
    context: ILineContext,
    isLong: boolean,
  ): SafeHtml {
    if (groupName === null) {
      const key = before === null ? 'linked-first' : `linked-after:${before}`;
      return this.renderLines(lines, key, 'h3', context);
    }
    // Planned work is news too, so a group with some is open as well.
    const hasNews = lines.some(({ state }) => state !== null && !isWell(state));
    const isOpen = !isLong || hasNews;
    return safeHtml`<details class="part-group" data-status-key="linked-group:${groupName}"${isOpen ? ' open' : ''}><summary>${renderPageIcon('chevron')}<h3>${groupName}</h3>${isLong ? renderSum(lines) : ''}</summary>
${this.renderLines(lines, `linked-of:${groupName}`, 'h4', context)}</details>
`;
  }

  /** @returns some lines as a list. */
  private renderLines(
    lines: readonly ISiteLinkedPage[],
    key: string,
    heading: 'h3' | 'h4',
    context: ILineContext,
  ): SafeHtml {
    return safeHtml`<ul class="linked-list" data-status-key="${key}">
${lines.map((line) => this.renderLine(line, heading, context))}</ul>
`;
  }

  /** @returns one line: the logo, the name as a link, what there is to say, and the state. */
  private renderLine(line: ISiteLinkedPage, heading: 'h3' | 'h4', context: ILineContext): SafeHtml {
    const { id, logoKey, name, state, url } = line;
    const hasNews = state !== null && !isWell(state);
    const logo =
      logoKey === null || !context.hasLogos
        ? ''
        : safeHtml`<img class="linked-logo" src="${toPageAddress(context.model.page, logoKey)}" width="24" height="24" alt="">`;
    const link = isSafeLink(url)
      ? safeHtml`<a href="${url}" rel="noreferrer">${name}</a>`
      : safeHtml`${name}`;
    return safeHtml`<li class="part linked-page${hasNews ? ' has-news' : ''}" data-status-key="linked:${id}">${logo}<${heading} class="part-name">${link}${this.renderNews(line, context)}</${heading}>${renderState(line)}</li>
`;
  }

  /** @returns since when a page has its state, or has not answered; nothing for one that is well. */
  private renderNews(line: ISiteLinkedPage, context: ILineContext): SafeHtml | string {
    const { sinceMs, state } = line;
    if (state === null || isWell(state)) return '';
    if (state === LinkedPageState.unknown) return this.renderSilence(line, context);
    const isPlanned = state === LinkedPageState.underMaintenance;
    if (!isPlanned && sinceMs === null) return '';
    const news = isPlanned
      ? words.plannedWork
      : words.since(this.time.formatPageClock(sinceMs ?? 0, context.model));
    return safeHtml` <small${whileCurrent}>${news}</small>`;
  }

  /** @returns since when a page has not answered, and what it said before; nothing when that is said above the list. */
  private renderSilence(
    { sinceMs, stateBefore }: ISiteLinkedPage,
    { isTimeSaidAbove, model }: ILineContext,
  ): SafeHtml | string {
    if (isTimeSaidAbove) return '';
    const silence =
      sinceMs === null
        ? words.noAnswerYet
        : words.noAnswerSince(this.time.formatPageClock(sinceMs, model));
    const before = stateBefore === null ? '' : words.before(states[stateBefore].inSentence);
    return safeHtml` <small>${silence}${before}</small>`;
  }
}

/** @returns whether a page says that all is well. */
function isWell(state: LinkedPageState): boolean {
  return state === LinkedPageState.operational;
}

/** @returns the state of a line, and hidden what is shown once nobody knows it any more. */
function renderState({ state }: ISiteLinkedPage): SafeHtml {
  if (state === null) return safeHtml`<span class="small muted">${words.linkOnly}</span>`;
  const { label, mark } = states[state];
  return isStateKnown({ state })
    ? safeHtml`${renderPageState(mark, label, whileCurrent)}${renderPageState(unknownState.mark, unknownState.label, onceOld)}`
    : renderPageState(mark, label);
}

/** @returns the sum of a group beside its name; nothing for a group of links alone. */
function renderSum(lines: readonly ISiteLinkedPage[]): SafeHtml | string {
  const summary = summariseLinkedPages(lines);
  if (summary.readCount === 0) return '';
  const unknown = renderPageState(unknownState.mark, unknownState.label, onceOld);
  const sum = isNothingKnown(summary)
    ? renderPageState(unknownState.mark, unknownState.label)
    : safeHtml`${renderKnownSum(summary)}${unknown}`;
  return safeHtml` <span class="group-sum">${sum}</span>`;
}

/** @returns the sum of a group in which some page answers: its trouble first, then what is not known, then planned work. */
function renderKnownSum(summary: ILinkedPageSummary): SafeHtml {
  const { failing, inWork, lineCount, readCount, silent } = summary;
  const worst = failing[0]?.state ?? null;
  if (worst !== null) {
    const affected = words.affected(failing.length, readCount);
    return renderPageState(states[worst].mark, affected, whileCurrent);
  }
  if (silent.length > 0) {
    const unanswered = words.withoutAnswer(silent.length, readCount);
    return renderPageState(unknownState.mark, unanswered, whileCurrent);
  }
  if (inWork.length > 0) {
    const planned = words.underMaintenance(inWork.length, readCount);
    return renderPageState('maintenance', planned, whileCurrent);
  }
  // A link without a state is not known to be well, so its group does not say "all".
  const good = readCount === lineCount ? words.allOperational : words.someOperational(readCount);
  return renderPageState('ok', good, whileCurrent);
}

/** @returns the groups, each where its first line stands, and between them the lines without one. */
function arrangeSections(lines: readonly ISiteLinkedPage[]): ILinkedPageSection[] {
  const sections: ILinkedPageSection[] = [];
  for (const line of lines) {
    const { groupName } = line;
    const last = sections.at(-1);
    const own =
      groupName === null
        ? [last].find((section) => section?.groupName === null)
        : sections.find((section) => section.groupName === groupName);
    if (own === undefined) {
      sections.push({ groupName, before: last?.groupName ?? null, lines: [line] });
    } else {
      own.lines.push(line);
    }
  }
  return sections;
}
