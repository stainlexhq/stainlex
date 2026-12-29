import { type IDowntime, IncidentState, type PageTimeService } from '@stainlex/status';

import { runningStates } from '../constants/downtime-choices.constant.js';
import { downtimeWords } from '../constants/downtime-words.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { personZoneWords } from '../constants/person-zone.constant.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import { renderMessage } from './admin-message.function.js';
import { renderFact } from './component-facts.function.js';
import {
  isEnded,
  toUpdateDraftName,
  isRunning,
  listComponentNames,
  toDowntimePath,
} from './downtime-facts.function.js';
import { renderSteps } from './downtime-steps.function.js';
import type { DowntimeTapService } from './downtime-tap.service.js';
import { findPresentMessage } from './downtime-values.function.js';
import { renderPanel } from './incident-facts.function.js';
import type { IncidentFormService } from './incident-form.service.js';
import { startForm } from './incident-form-state.function.js';
import { emptyValues } from './incident-values.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { renderUpdateText } from './update-text.function.js';

const { facts: words, update: updateWords, due: dueWords } = downtimeWords;

/** Puts the panels of the screen of one downtime together (F50, design appendix §D, screen 5). */
export class DowntimeContentService {
  /**
   * @param taps - draws the buttons of one press.
   * @param fields - draws the form for an update.
   * @param pageTime - writes days and times.
   */
  constructor(
    private readonly taps: DowntimeTapService,
    private readonly fields: IncidentFormService,
    private readonly pageTime: PageTimeService,
  ) {}

  /**
   * Draws a downtime as it is now, with what its state asks for.
   *
   * @param view - who looks, in which zone, and the page.
   * @param downtime - the downtime.
   * @param update - the form for an update, when it was sent already.
   * @returns the panels.
   */
  renderDowntime(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    update: IIncidentFormState = startUpdate(view, downtime),
  ): SafeHtml {
    const facts = this.renderFacts(view, downtime);
    if (isEnded(downtime) || (isRunning(downtime) && !view.isEditor)) {
      return facts;
    }
    const first = isRunning(downtime)
      ? safeHtml`<div class="stack">
${this.taps.renderFinish(view, downtime)}
${this.renderUpdateForm(view, downtime, update)}
</div>
${facts}`
      : safeHtml`${facts}
${this.renderNext(view, downtime)}`;
    return safeHtml`${view.isEditor ? renderDue(view, downtime) : ''}<div class="columns columns-even">
${first}
</div>
${view.isEditor ? this.taps.renderCancel(view, downtime) : ''}`;
  }

  /**
   * Draws what readers see of a downtime now.
   *
   * @param view - the page.
   * @param downtime - the downtime.
   * @returns the panel.
   */
  renderFacts(view: IDowntimeScreenView, downtime: IDowntime): SafeHtml {
    const { scheduledFor, scheduledUntil } = downtime;
    const { timeZone } = view.page;
    const window = this.pageTime.formatWindow(scheduledFor, scheduledUntil, timeZone);
    const zoneName = this.pageTime.formatZone(scheduledFor, timeZone);
    const text = renderUpdateText(findPresentMessage(downtime));
    const names = listComponentNames(view, downtime);
    const end = downtime.steps.release.isOn ? words.released : words.kept;
    const facts = [
      ...(names.length === 0 ? [] : [renderFact(downtimeWords.components, names.join(', '))]),
      renderFact(words.message, safeHtml`<div class="written">${text}</div>`),
      renderFact(words.readersSee, `${window} ${zoneName}`),
      ...(isRunning(downtime) ? [renderFact(words.then, end)] : []),
    ];
    return renderPanel(downtimeWords.onPage, safeHtml`<dl class="details">${facts}</dl>`);
  }

  /**
   * Draws a text that has nowhere to go any more, so that the person can still copy it.
   *
   * @param message - the text.
   * @returns the panel.
   */
  renderKeptText(message: string): SafeHtml {
    return renderPanel(
      updateWords.yourText,
      safeHtml`<div class="form-section"><textarea class="input" rows="4" readonly aria-label="${updateWords.yourText}">
${message}</textarea></div>`,
    );
  }

  private renderNext(view: IDowntimeScreenView, downtime: IDowntime): SafeHtml {
    const { zoneId } = view.zone;
    const times = {
      start: this.pageTime.formatClock(downtime.scheduledFor, zoneId),
      end: this.pageTime.formatClock(downtime.scheduledUntil, zoneId),
    };
    return renderSteps(
      times,
      downtime.steps.release.isOn,
      personZoneWords.short(view.zone.place),
      false,
    );
  }

  /** @returns the form for an update. Checking follows the work, and there is no way back from it. */
  private renderUpdateForm(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    state: IIncidentFormState,
  ): SafeHtml {
    const isChecking = downtime.state === IncidentState.verifying;
    const path = toDowntimePath(downtime);
    const hidden = { action: 'update', ...(isChecking ? { state: downtime.state } : {}) };
    const wayOut = safeHtml`<a class="button button-quiet" href="${path}">${updateWords.leaveMineOut}</a>`;
    const end = {
      consequence: incidentWords.soon,
      buttonLabel: state.isConflict ? updateWords.postAnyway : updateWords.post,
      confirmLabel: updateWords.post,
      isSecondary: true,
      ...(state.isConflict ? { wayOut } : {}),
    };
    return renderPanel(
      updateWords.title,
      safeHtml`<form method="post" action="${path}" autocomplete="off" data-incident data-draft="${toUpdateDraftName(view, downtime)}"${state.values.message === '' ? ' data-draft-fresh' : ''}>
${this.fields.renderHidden(view, state, hidden)}
<div class="form-section">
${isChecking ? '' : this.fields.renderState(state, runningStates)}
${this.fields.renderMessage(state)}
${this.fields.renderTextPreview(state)}
</div>
${this.fields.renderEnd(state.notes, end)}
</form>`,
    );
  }
}

/**
 * Begins the form for an update of a running downtime.
 *
 * @param view - the page.
 * @param downtime - the downtime.
 * @returns the form. It holds the title too, for a downtime that is deleted meanwhile.
 */
export function startUpdate(view: IDowntimeScreenView, downtime: IDowntime): IIncidentFormState {
  return startForm(view, { ...emptyValues, name: downtime.name, state: downtime.state });
}

/** @returns what somebody has to do because a planned time has passed; nothing while it has not. */
function renderDue({ nowMs }: IDowntimeScreenView, downtime: IDowntime): SafeHtml | string {
  const isOver = downtime.scheduledUntil <= nowMs;
  if (isRunning(downtime)) {
    return isOver
      ? renderMessage({ tone: 'ask', title: dueWords.endTitle, text: dueWords.endText })
      : '';
  }
  if (isOver) {
    return renderMessage({ tone: 'ask', title: dueWords.overTitle, text: dueWords.overText });
  }
  return downtime.scheduledFor <= nowMs
    ? renderMessage({ tone: 'ask', title: dueWords.startTitle, text: dueWords.startText })
    : '';
}
