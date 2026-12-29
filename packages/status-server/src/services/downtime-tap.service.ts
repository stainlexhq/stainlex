import { type IDowntime, IncidentState, type IStatusContentServices } from '@stainlex/status';

import { downtimeWords, type DowntimeDeed } from '../constants/downtime-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IDowntimeRequest } from '../interfaces/i-downtime-request.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type { AdminFormService } from './admin-form.service.js';
import type { ChangeFormService } from './change-form.service.js';
import { renderConfirm } from './confirm-form.function.js';
import { isRunning, toDowntimePath } from './downtime-facts.function.js';
import { renderPanel } from './incident-facts.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText } from './sent-form.function.js';

const { taps: words, cancel: cancelWords } = downtimeWords;

const minuteMs = 60_000;

/** What a button of one press sends; for "+30 min" and "+1 h" the new end, so that a second press adds nothing more. */
const extendPattern = /^extend:(\d{12,14})$/;

/** The state each button moves a downtime to, and what the screen says then. */
const moves: ReadonlyMap<string, readonly [IncidentState, DowntimeDeed]> = new Map([
  ['start', [IncidentState.inProgress, 'started']],
  ['finish', [IncidentState.completed, 'finished']],
  ['cancel', [IncidentState.cancelled, 'cancelled']],
]);

/** Starts, finishes, extends and cancels downtime with one press, and draws the buttons (F50, design part 2 §8.3). */
export class DowntimeTapService {
  /**
   * @param forms - draws the hidden fields.
   * @param changeForms - makes and reads what every change carries.
   * @param content - changes the downtime.
   */
  constructor(
    private readonly forms: AdminFormService,
    private readonly changeForms: ChangeFormService,
    private readonly content: IStatusContentServices,
  ) {}

  /** @returns the button that starts a downtime. It is the first thing to do once the planned start has passed. */
  renderStart(view: IDowntimeScreenView, downtime: IDowntime): SafeHtml {
    const isDue = downtime.scheduledFor <= view.nowMs;
    return safeHtml`<form class="tap" method="post" action="${toDowntimePath(downtime)}">${this.renderHidden(view)}<button class="button${isDue ? '' : ' button-secondary'}" name="action" value="start">${words.start}</button></form>`;
  }

  /** @returns the panel with the buttons that finish a running downtime or give it more time. */
  renderFinish(view: IDowntimeScreenView, downtime: IDowntime): SafeHtml {
    const { zoneId } = view.zone;
    // More time counts from now once the planned end has passed, in whole minutes.
    const nowMs = Math.ceil(view.nowMs / minuteMs) * minuteMs;
    const [half, hour] = [30, 60].map(
      (minutes) => Math.max(downtime.scheduledUntil, nowMs) + minutes * minuteMs,
    ) as [number, number];
    const toClock = (atMs: number): string => formatClockBeside(atMs, view.nowMs, zoneId);
    return renderPanel(
      words.title,
      safeHtml`<form class="panel-body" method="post" action="${toDowntimePath(downtime)}">${this.renderHidden(view)}<div class="actions"><button class="button" name="action" value="finish">${words.finish}</button><button class="button button-secondary" name="action" value="extend:${half}">${words.halfHour}</button><button class="button button-secondary" name="action" value="extend:${hour}">${words.hour}</button></div>
<p class="hint">${words.will(toClock(half), toClock(hour))}</p></form>`,
    );
  }

  /** @returns the question before a downtime is cancelled: it cannot be brought back (F50, look guide §8.3). */
  renderCancel(view: IDowntimeScreenView, downtime: IDowntime): SafeHtml {
    return renderConfirm(this.forms, {
      path: toDowntimePath(downtime),
      member: view.member,
      hiddenFields: this.changeForms.createFields(view.page, { action: 'cancel' }),
      summary: cancelWords.summary,
      question: cancelWords.question(downtime.name),
      text: isRunning(downtime) ? cancelWords.textRunning : cancelWords.textPlanned,
      buttonLabel: cancelWords.button,
      ...{ isOpen: false, isRecentSignInNeeded: false },
    });
  }

  /**
   * Does what a button of one press says.
   *
   * @param request - the form and the downtime.
   * @returns what was done; `null` for more time that is over already, because the screen was open for long.
   * @throws {RequestRefusedException} 400 for a button that no form of ours has.
   */
  async apply({ form, view, downtime }: IDowntimeRequest): Promise<DowntimeDeed | null> {
    const action = readText(form, 'action');
    // Each button is a change of its own: the panel has three over one set of hidden fields.
    const request = this.changeForms.readRequest(form, view.page, view.member, action);
    const { downtimes } = this.content;
    const scheduledUntil = Number(extendPattern.exec(action)?.[1] ?? 0);
    if (scheduledUntil > view.nowMs) {
      await downtimes.change(request, downtime.id, { scheduledUntil });
      return 'extended';
    }
    if (scheduledUntil > 0) {
      return null;
    }
    const [state, deed] = moves.get(action) ?? [];
    if (state === undefined || deed === undefined) {
      throw new RequestRefusedException(400);
    }
    // Without a text, readers get the usual sentence.
    await downtimes.update(request, downtime.id, { state });
    return deed;
  }

  private renderHidden({ page, member }: IDowntimeScreenView): SafeHtml {
    const fields = this.changeForms.createFields(page);
    return safeHtml`${this.forms.renderToken(member)}${this.forms.renderHiddenFields(fields)}`;
  }
}
