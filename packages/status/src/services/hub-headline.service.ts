import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ILinkedPageSummary } from '../interfaces/i-linked-page-summary.js';
import type { INamedState } from '../interfaces/i-named-state.js';
import type { IPageHeadline } from '../interfaces/i-page-headline.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { joinSentences, listStates, toFigure } from './headline-parts.function.js';
import { renderWhileCurrent } from './known-state.function.js';
import {
  findLastRead,
  isNothingKnown,
  summariseLinkedPages,
} from './linked-page-summary.function.js';
import { toServiceName } from './page-name.function.js';
import type { PageTimeService } from './page-time.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const words = linkedPageWords.headline;
const ownWords = pageWords.headline;

/** What the headline names already, so that the line under it does not say it again. */
type NamedAbove = 'the worst' | 'the maintenance' | 'nothing';

/**
 * Says how the listed status pages are: the headline of a hub, and the sentence about a supplier in trouble on a page with
 * components (F50, hub design H6).
 *
 * @remarks
 * Only pages that are read are counted, never a link without a state. "All" is said only when every one of them answered and
 * is well. What rests on their states goes away with them when the page is out of date.
 */
export class HubHeadlineService {
  /** @param time - writes days and times. */
  constructor(private readonly time: PageTimeService) {}

  /**
   * @param model - the public model of a hub.
   * @returns the headline about its list.
   */
  resolveHeadline(model: ISiteModel): IPageHeadline {
    const summary = summariseLinkedPages(model.linkedPages);
    const { failing, inWork, readCount, silent, wellCount } = summary;
    const [worst] = failing;
    if (readCount === 0 || isNothingKnown(summary)) return this.describeNothing(model, readCount);
    if (worst !== undefined) return this.describeTrouble(model, summary, worst);
    if (silent.length > 0 && wellCount > 0) {
      const before = words.someOf(wellCount, readCount);
      const highlighted = ownWords.operational;
      return this.buildHeadline(model, { state: 'unknown', before, highlighted });
    }
    return inWork.length > 0
      ? this.describeMaintenance(model, inWork)
      : this.buildHeadline(model, {
          ...{ state: 'ok', before: ownWords.allSystems, highlighted: ownWords.operational },
        });
  }

  /**
   * Says in the line under the headline how the listed pages are.
   *
   * @param model - the public model of a hub.
   * @param namedAbove - what the headline names already.
   * @returns the sentences, with what is said instead once the page is out of date; `null` when the headline says it all.
   */
  describeList(model: ISiteModel, namedAbove: NamedAbove = 'nothing'): SafeHtml | null {
    const summary = summariseLinkedPages(model.linkedPages);
    if (summary.readCount === 0) return safeHtml`${words.noOwnState} ${words.openOne}`;
    if (isNothingKnown(summary)) {
      const lastRead = findLastRead(summary.silent);
      return safeHtml`${lastRead === null ? words.noneReadYet : words.noneReadSince(this.time.formatPageClock(lastRead, model))}`;
    }
    const sentences = joinSentences([
      ...listStates(listUnnamed(summary, namedAbove)),
      this.describeSilent(model, summary),
      describeWell(summary),
    ]);
    return sentences === null ? null : renderWhileCurrent(sentences, words.openOne);
  }

  /**
   * @param model - the public model of a page with components.
   * @returns the sentence that names the worst of the listed pages; `null` while none has trouble.
   */
  describeSupplier({ linkedPages }: ISiteModel): SafeHtml | null {
    const { failing } = summariseLinkedPages(linkedPages);
    const [worst] = failing;
    if (worst === undefined || worst.state === null) return null;
    const { reported } = linkedPageWords.states[worst.state];
    const sentence = words.supplierReports(reported, failing.length - 1);
    return renderWhileCurrent(safeHtml`<b>${worst.name}</b>${sentence}`, null);
  }

  /** A list of links alone, or one of which no page answers. */
  private describeNothing(model: ISiteModel, readCount: number): IPageHeadline {
    const [before, highlighted] = words.noInformation;
    return this.buildHeadline(
      model,
      readCount === 0
        ? {
            ...{ state: null, isAboutStates: false },
            before: words.pagesOf(toServiceName(model.page.name)),
          }
        : { state: 'unknown', before, highlighted, isAboutStates: false },
    );
  }

  /** The pages with trouble, the worst first, and since when there is some. */
  private describeTrouble(
    model: ISiteModel,
    { failing }: ILinkedPageSummary,
    worst: ISiteLinkedPage,
  ): IPageHeadline {
    const { inSentence, mark } = linkedPageWords.states[worst.state ?? LinkedPageState.unknown];
    const isOnlyOne = failing.length === 1;
    const starts = failing.flatMap(({ sinceMs }) => sinceMs ?? []);
    return this.buildHeadline(
      model,
      {
        state: mark,
        before: isOnlyOne
          ? ownWords.isInState(worst.name)
          : words.severalAre(worst.name, failing.length - 1),
        highlighted: isOnlyOne ? inSentence : ownWords.affected,
        facts:
          starts.length === 0
            ? []
            : [toFigure(words.since, this.time.formatPageClock(Math.min(...starts), model))],
      },
      'the worst',
    );
  }

  /** Planned work, and no trouble. */
  private describeMaintenance(
    model: ISiteModel,
    inWork: readonly ISiteLinkedPage[],
  ): IPageHeadline {
    const name = inWork[0]?.name ?? '';
    const after =
      inWork.length === 1
        ? ownWords.plannedFor(name)
        : words.plannedForSeveral(name, inWork.length - 1);
    const fields = { highlighted: ownWords.plannedMaintenance, after };
    return this.buildHeadline(model, { state: 'maintenance', ...fields }, 'the maintenance');
  }

  /** @returns a headline with the line about the list under it. */
  private buildHeadline(
    model: ISiteModel,
    fields: Partial<IPageHeadline> & Pick<IPageHeadline, 'state'>,
    namedAbove: NamedAbove = 'nothing',
  ): IPageHeadline {
    return {
      ...{ before: '', highlighted: '', after: '', facts: [], isAboutStates: true },
      lede: this.describeList(model, namedAbove),
      ...fields,
    };
  }

  /** @returns the sentence about the pages that do not answer; `null` when all do. */
  private describeSilent(
    model: ISiteModel,
    { failing, silent }: ILinkedPageSummary,
  ): SafeHtml | null {
    const [first] = silent;
    if (first === undefined) return null;
    if (silent.length > 1) {
      return safeHtml`<b>${first.name}</b>${words.severalDoNotAnswer(silent.length - 1)}`;
    }
    // Beside real trouble the time is only in the list.
    const sentence =
      failing.length > 0 || first.sinceMs === null
        ? words.doesNotAnswer
        : words.hasNotAnsweredSince(this.time.formatPageClock(first.sinceMs, model));
    return safeHtml`<b>${first.name}</b>${sentence}`;
  }
}

/** @returns the pages with trouble or in work that the headline does not name. */
function listUnnamed(
  { failing, inWork }: ILinkedPageSummary,
  namedAbove: NamedAbove,
): INamedState[] {
  const unwell = [...failing, ...inWork];
  const isNamed =
    namedAbove === 'the maintenance' || (namedAbove === 'the worst' && unwell.length === 1);
  return isNamed
    ? []
    : unwell.map(({ name, state }) => ({
        name,
        inSentence: linkedPageWords.states[state ?? LinkedPageState.unknown].inSentence,
      }));
}

/** @returns the sentence about the pages that are well; `null` when none is. */
function describeWell({ lineCount, readCount, wellCount }: ILinkedPageSummary): string | null {
  if (wellCount === 0) return null;
  return wellCount === readCount
    ? words.allReport(wellCount, readCount === lineCount)
    : words.othersReport(wellCount);
}
