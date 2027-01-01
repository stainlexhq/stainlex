import { clockTimes, type IDowntime, IncidentState, type PageTimeService } from '@stainlex/status';

import { describeDowntimeTold } from '../browser/tell-text.js';
import { runningStates } from '../constants/downtime-choices.constant.js';
import { downtimeWords } from '../constants/downtime-words.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { tellWords } from '../browser/tell-words.js';
import { personZoneWords } from '../constants/person-zone.constant.js';
import type { IDowntimeTellParts } from '../interfaces/i-downtime-tell-parts.js';
import type { ITapTelling } from '../interfaces/i-downtime-telling.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type { IDueAct } from '../interfaces/i-due-act.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import { renderMessage } from './admin-message.function.js';
import { renderFact } from './component-facts.function.js';
import {
  isEnded,
  isRunning,
  listComponentNames,
  toDowntimePath,
  toUpdateDraftName,
} from './downtime-facts.function.js';
import { formatTeamTime, renderSteps } from './downtime-steps.function.js';
import type { DowntimeTapService } from './downtime-tap.service.js';
import { findPresentMessage } from './downtime-values.function.js';
import { describeCounts } from './delivery-count.service.js';
import { renderPanel } from './incident-facts.function.js';
import type { IncidentFormService } from './incident-form.service.js';
import { startForm } from './incident-form-state.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { emptyValues } from './incident-values.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { renderTellSentence, renderTellSwitch } from './tell-form.function.js';
import { renderUpdateText } from './update-text.function.js';

const { facts: words, update: updateWords } = downtimeWords;

/** What is known of a downtime that is not over. */
interface IOpenState {
  telling: ITapTelling | null;
  /** What readers see. */
  facts: SafeHtml;
}

/** How a downtime runs. */
interface IRunningState {
  telling: ITapTelling | null;
  /** Whether its end waits for the checks. */
  isHeld: boolean;
}

/** Puts the panels of the screen of one downtime together (F50, design appendix §D, screen 5). */
export class DowntimeContentService {
  /**
   * @param taps - draws the buttons of one press.
   * @param fields - draws the form for an update.
   * @param pageTime - writes days and times.
   * @param tellParts - says what a passed time means, and knows who is told and what became of it.
   */
  constructor(
    private readonly taps: DowntimeTapService,
    private readonly fields: IncidentFormService,
    private readonly pageTime: PageTimeService,
    private readonly tellParts: IDowntimeTellParts,
  ) {}

  /**
   * Draws a downtime as it is now, with what its state asks for.
   *
   * @param view - who looks, in which zone, and the page.
   * @param downtime - the downtime.
   * @param update - the form for an update, when it was sent already.
   * @returns the panels.
   */
  async renderDowntime(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    update: IIncidentFormState = startUpdate(view, downtime),
  ): Promise<SafeHtml> {
    const telling = await this.tellParts.downtimeTells.findTapTelling(view.page.id, downtime);
    const toldPanel = telling === null ? '' : await this.renderTold(view, downtime);
    const facts = safeHtml`${this.renderFacts(view, downtime)}${toldPanel}`;
    if (isEnded(downtime) || (isRunning(downtime) && !view.isEditor)) {
      return safeHtml`<div class="stack">${facts}</div>`;
    }
    const cancel = view.isEditor ? this.taps.renderCancel(view, downtime, telling) : '';
    return safeHtml`${await this.renderOpen(view, downtime, update, { telling, facts })}
${cancel}`;
  }

  /** @returns a downtime that is planned or running: what to do about it, and what readers see. */
  private async renderOpen(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    update: IIncidentFormState,
    { telling, facts }: IOpenState,
  ): Promise<SafeHtml> {
    const due = await this.findDue(view, downtime);
    const panels = isRunning(downtime)
      ? safeHtml`${await this.renderRunning(view, downtime, update, { telling, isHeld: due?.by === 'heldEnd' })}
<div class="stack">${facts}</div>`
      : safeHtml`<div class="stack">${facts}</div>
${this.renderNext(view, downtime, telling)}`;
    const trouble = await this.tellParts.mailTroubles.renderNote(view);
    return safeHtml`${trouble}${this.renderDue(view, downtime, due, telling)}<div class="columns columns-even">
${panels}
</div>`;
  }

  /** @returns what a person can do while it runs. While its end is held, the buttons to finish are in the message. */
  private async renderRunning(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    update: IIncidentFormState,
    { telling, isHeld }: IRunningState,
  ): Promise<SafeHtml> {
    return safeHtml`<div class="stack">
${isHeld ? '' : this.taps.renderFinish(view, downtime, telling)}
${await this.renderUpdateForm(view, downtime, update)}
</div>`;
  }

  /** @returns what follows from a passed time. A reader can do nothing about it, so for one there is nothing. */
  private async findDue(view: IDowntimeScreenView, downtime: IDowntime): Promise<IDueAct | null> {
    return view.isEditor ? this.tellParts.downtimeClock.dues.findDue(view, downtime) : null;
  }

  /** @returns what a passed time means. While checks still fail, the choice is right there. */
  private renderDue(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    due: IDueAct | null,
    telling: ITapTelling | null,
  ): SafeHtml | string {
    if (due === null) {
      return '';
    }
    const { title, text, by } = due;
    return by === 'heldEnd'
      ? this.taps.renderHeld(view, downtime, title, telling)
      : renderMessage({ tone: 'ask', title, text });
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

  /** @returns what became of telling people of each update and of the reminder; nothing while there is nothing to tell of. */
  private async renderTold(
    { nowMs, zone }: IDowntimeScreenView,
    { id, updates }: IDowntime,
  ): Promise<SafeHtml | string> {
    const told = await this.tellParts.deliveryCounts.listTold(id);
    if (told.length === 0) return '';
    const states = new Map(
      updates.map((update) => [update.id, incidentWords.states[update.state]]),
    );
    const rows = told.map((notice) => {
      const time = formatClockBeside(notice.createdAt, nowMs, zone.zoneId);
      const name = states.get(notice.occasion) ?? tellWords.counts.reminder;
      return safeHtml`<li><div><span class="row-title">${name}</span><p>${describeCounts(notice)}</p></div><time class="figure">${time}</time></li>
`;
    });
    return renderPanel(tellWords.counts.title, safeHtml`<ul class="rows">${rows}</ul>`);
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

  private renderNext(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    telling: ITapTelling | null,
  ): SafeHtml {
    const { zoneId } = view.zone;
    const { scheduledFor, scheduledUntil, steps } = downtime;
    const shown = {
      start: this.pageTime.formatClock(scheduledFor, zoneId),
      end: this.pageTime.formatClock(scheduledUntil, zoneId),
      before: this.pageTime.formatClock(scheduledFor - clockTimes.remindBeforeMs, zoneId),
      told: describeDowntimeTold(
        telling?.offer ?? null,
        {
          ...{ startMs: scheduledFor, nowMs: view.nowMs, isNew: false, isTelling: false },
          ...{ hasNews: false, newsMs: telling?.newsMs ?? null },
          telling: steps.telling,
        },
        true,
      ),
      team: formatTeamTime(this.pageTime, scheduledFor, zoneId, view.nowMs),
      ...{ isStarting: steps.start.isOn, isEnding: steps.end.isOn },
      isReleasing: steps.release.isOn,
      ...{ zoneText: personZoneWords.short(view.zone.place), isNew: false },
    };
    return renderSteps(shown, this.tellParts.downtimeClock.hasTeamAlerts);
  }

  /** @returns the form for an update. Checking follows the work, and there is no way back from it. */
  private async renderUpdateForm(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    state: IIncidentFormState,
  ): Promise<SafeHtml> {
    const offer = await this.tellParts.tells.findOfferFor(view.page.id, downtime);
    const isChecking = downtime.state === IncidentState.verifying;
    const path = toDowntimePath(downtime);
    const hidden = { action: 'update', ...(isChecking ? { state: downtime.state } : {}) };
    const wayOut = safeHtml`<a class="button button-quiet" href="${path}">${updateWords.leaveMineOut}</a>`;
    const end = {
      tellSwitch: renderTellSwitch(offer, state.values),
      consequence: safeHtml`${incidentWords.soon}${renderTellSentence(offer)}`,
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
