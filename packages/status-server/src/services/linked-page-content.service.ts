import { type ILinkedPage, type ILinkedPageShown, LinkedPageState } from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import type { IChangeSetback } from '../interfaces/i-change-setback.js';
import type { ILinkedPageReading } from '../interfaces/i-linked-page-reading.js';
import type {
  ILinkedPageScreenTools,
  ILinkedPageScreenView,
} from '../interfaces/i-linked-page-screen.js';
import { renderMessage } from './admin-message.function.js';
import { renderFact } from './component-facts.function.js';
import { renderConfirm } from './confirm-form.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { renderShownState, resolveShown, toLinkedPagePath } from './linked-page-facts.function.js';
import type { LinkedPageFormService } from './linked-page-form.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { found: foundWords, list: listWords, one: words } = linkedPageWords;

/** Draws what is under the name of one listed status page (F50, hub design H3.4). */
export class LinkedPageContentService {
  /**
   * @param tools - draws the forms.
   * @param fieldForms - draws the fields.
   */
  constructor(
    private readonly tools: ILinkedPageScreenTools,
    private readonly fieldForms: LinkedPageFormService,
  ) {}

  /**
   * Draws the form, what was read, and the way to remove the line.
   *
   * @param view - the list as it is.
   * @param line - the line.
   * @param reading - the values, and what is wrong with them; what is saved, when left out.
   * @returns the content.
   */
  renderForms(
    view: ILinkedPageScreenView,
    line: ILinkedPage,
    reading: ILinkedPageReading = { fields: line, errors: new Map() },
  ): SafeHtml {
    const form = this.tools.forms.renderForm({
      title: words.details,
      ...this.toForm(view, line, reading),
      buttonLabel: listWords.save,
    });
    return safeHtml`<div class="columns"><div class="stack">${form}
${this.renderRemoval(view, line)}</div>
${renderSide(view, line)}</div>`;
  }

  /**
   * Draws the line for somebody who may only look.
   *
   * @param view - the list as it is.
   * @param line - the line.
   * @returns the content.
   */
  renderReadOnly(view: ILinkedPageScreenView, line: ILinkedPage): SafeHtml {
    return safeHtml`<div class="columns"><div class="stack">${renderFields(line, words.details)}</div>
${renderSide(view, line)}</div>`;
  }

  /**
   * Draws both versions of a line: the person's own, ready to be sent again, beside what is on the page.
   *
   * @param view - the list as it is.
   * @param line - the line.
   * @param reading - what the person sent.
   * @param setback - why it was not saved. A field that only the other one changed gets the new value.
   * @returns the content.
   */
  renderBothVersions(
    view: ILinkedPageScreenView,
    line: ILinkedPage,
    { fields }: ILinkedPageReading,
    { title, text, untouchedFields }: IChangeSetback,
  ): SafeHtml {
    const taken = Object.fromEntries(
      Object.entries(line).filter(([name]) => name in fields && untouchedFields.has(name)),
    );
    const form = this.tools.forms.renderForm({
      title: componentWords.yours,
      ...this.toForm(view, line, { fields: { ...fields, ...taken }, errors: new Map() }),
      buttonLabel: componentWords.component.saveAnyway,
      wayOut: safeHtml`<a class="button button-quiet" href="${toLinkedPagePath(line)}">${componentWords.leaveMineOut}</a>`,
    });
    return safeHtml`${renderMessage({ tone: 'ask', title, text })}<div class="columns columns-even">
${form}
${renderFields(line, componentWords.onPageNow)}
</div>`;
  }

  /**
   * Draws the way to remove the line: folded away, and a question once it is opened (F50, look guide §8.3).
   *
   * @param view - who looks, and the page.
   * @param line - the line.
   * @param isOpen - whether the question is open already.
   * @returns the question. It needs no recent sign-in: the line can be added again.
   */
  renderRemoval(
    { member, page }: ILinkedPageScreenView,
    line: ILinkedPage,
    isOpen = false,
  ): SafeHtml {
    const { changeForms, forms } = this.tools;
    return renderConfirm(forms, {
      path: toLinkedPagePath(line),
      member,
      hiddenFields: changeForms.createFields(page, { action: 'remove' }),
      summary: words.remove,
      question: words.removeQuestion(line.name),
      text: words.removeText,
      buttonLabel: words.removeIt,
      ...{ isOpen, isRecentSignInNeeded: false },
    });
  }

  /** @returns what every form with the fields of a line has. */
  private toForm(
    view: ILinkedPageScreenView,
    line: ILinkedPage,
    reading: ILinkedPageReading,
  ): Omit<Parameters<ILinkedPageScreenTools['forms']['renderForm']>[0], 'buttonLabel'> {
    const logo = this.fieldForms.toHiddenLogo(reading.fields.logoKey);
    return {
      path: toLinkedPagePath(line),
      member: view.member,
      hiddenFields: this.tools.changeForms.createFields(view.page, { action: 'save', ...logo }),
      sections: [this.fieldForms.renderFields(view, reading)],
      consequence: listWords.soon,
      hasFiles: true,
    };
  }
}

/** @returns what is saved of a line, as facts. */
function renderFields(
  { groupName, isRead, logoKey, name, url }: ILinkedPage,
  title: string,
): SafeHtml {
  const logo =
    logoKey === null
      ? words.none
      : safeHtml`<span class="chosen-image"><img src="/${logoKey}" alt=""></span>`;
  return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${title}</h2></div>
<dl class="details">${renderFact(foundWords.name, name)}${renderFact(words.address, url)}${renderFact(foundWords.group, groupName ?? words.none)}${renderFact(words.logo, logo)}${renderFact(words.state, isRead ? words.shown : words.notShown)}</dl></section>`;
}

/** @returns what stands beside a line: what was read of it, and how readers see it. */
function renderSide(view: ILinkedPageScreenView, line: ILinkedPage): SafeHtml {
  return safeHtml`<div class="stack">${renderRead(view, line)}
${renderPreview(view, line)}</div>`;
}

/** @returns what the last reads of a line gave. */
function renderRead(view: ILinkedPageScreenView, line: ILinkedPage): SafeHtml {
  const read = view.reads.get(line.id);
  const { sinceMs, state } = resolveShown(view, line);
  const toTime = (atMs: number): string => formatClockBeside(atMs, view.nowMs, view.zone.zoneId);
  if (state === null || read === undefined) {
    const text = state === null ? words.notRead : listWords.notReadYet;
    return renderReadPanel(safeHtml`<p class="panel-body muted">${text}</p>`);
  }
  const label = linkedPageWords.states[state];
  const { problem, readAt } = read;
  return renderReadPanel(
    safeHtml`<dl class="details">${renderFact(words.state, sinceMs === null ? label : words.stateSince(label, toTime(sinceMs)))}${renderFact(words.lastRead, readAt === null ? words.never : toTime(readAt))}${problem === null ? '' : renderFact(words.lastTry, safeHtml`${toTime(read.triedAt)}. ${problem}`)}${renderFact(words.from, words.summaryFile)}</dl>`,
  );
}

function renderReadPanel(content: SafeHtml): SafeHtml {
  return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.whatWeRead}</h2></div>${content}</section>`;
}

/** @returns since when readers see a state, in the words of the public list; empty where that says nothing of it. */
function describeForReaders(view: ILinkedPageScreenView, shown: ILinkedPageShown): string {
  const { sinceMs, state } = shown;
  if (sinceMs === null || state === LinkedPageState.operational) return '';
  const time = formatClockBeside(sinceMs, view.nowMs, view.page.timeZone);
  return state === LinkedPageState.unknown ? words.noAnswerSince(time) : words.since(time);
}

/** @returns the line as readers see it. The script keeps the name in step with the field. */
function renderPreview(view: ILinkedPageScreenView, line: ILinkedPage): SafeHtml {
  const shown = resolveShown(view, line);
  const news = describeForReaders(view, shown);
  const note = news === '' ? '' : safeHtml`<p class="muted">${news}</p>`;
  const state = shown.state === null ? '' : renderShownState(shown);
  return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${foundWords.readersSee}</h2></div><div class="panel-body"><ul class="preview preview-list"><li><div><b data-mirror="name">${line.name}</b>${note}</div>${state}</li></ul></div></section>`;
}
