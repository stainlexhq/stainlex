import {
  downtimeFormWords,
  type IDowntime,
  type IDowntimeChange,
  IncidentState,
  type IStatusContentServices,
  PageTimeService,
} from '@stainlex/status';

import { downtimeWords, type DowntimeDeed } from '../constants/downtime-words.constant.js';
import { tellWords } from '../browser/tell-words.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IDowntimeRequest } from '../interfaces/i-downtime-request.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type { ITapTelling } from '../interfaces/i-downtime-telling.js';
import { renderIcon } from './admin-icon.function.js';
import type { AdminFormService } from './admin-form.service.js';
import type { ChangeFormService } from './change-form.service.js';
import { renderConfirm } from './confirm-form.function.js';
import { isRunning, toDowntimePath } from './downtime-facts.function.js';
import type { DowntimeTellService } from './downtime-tell.service.js';
import { renderPanel } from './incident-facts.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText } from './sent-form.function.js';

const { taps: words, cancel: cancelWords, due: dueWords } = downtimeWords;

const minuteMs = 60_000;

/** What a button of one press sends; for "+30 min" and "+1 h" the new end, so that a second press adds nothing more. */
const extendPattern = /^extend:(\d{12,14})$/;

/** What the button sends that finishes downtime whose checks still fail, and goes on to a new incident. */
export const finishAndReport = 'finishAndReport';

/** The state each button moves a downtime to, and what the screen says then. */
const moves: ReadonlyMap<string, readonly [IncidentState, DowntimeDeed]> = new Map([
  ['start', [IncidentState.inProgress, 'started']],
  ['finish', [IncidentState.completed, 'finished']],
  [finishAndReport, [IncidentState.completed, 'finished']],
  ['cancel', [IncidentState.cancelled, 'cancelled']],
]);

/** The ends that the buttons for more time give, in milliseconds since 1970. */
interface ILaterEnds {
  half: number;
  hour: number;
}

/** Starts, finishes, extends and cancels downtime with one press, and draws the buttons (F50, design part 2 §8.3). */
export class DowntimeTapService {
  private readonly pageTime = new PageTimeService();

  /**
   * @param forms - draws the hidden fields.
   * @param changeForms - makes and reads what every change carries.
   * @param content - changes the downtime.
   * @param tells - says whom each button tells.
   */
  constructor(
    private readonly forms: AdminFormService,
    private readonly changeForms: ChangeFormService,
    private readonly content: IStatusContentServices,
    private readonly tells: Pick<DowntimeTellService, 'findTapTelling'>,
  ) {}

  /** @returns the button that starts a downtime. It is the first thing to do once the planned start has passed. */
  renderStart(view: IDowntimeScreenView, downtime: IDowntime): SafeHtml {
    const isDue = downtime.scheduledFor <= view.nowMs;
    return safeHtml`<form class="tap" method="post" action="${toDowntimePath(downtime)}">${this.renderHidden(view)}<button class="button${isDue ? '' : ' button-secondary'}" name="action" value="start">${words.start}</button></form>`;
  }

  /** @returns the panel with the buttons that finish a running downtime or give it more time. */
  renderFinish(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    telling: ITapTelling | null,
  ): SafeHtml {
    const { zoneId } = view.zone;
    const { half, hour } = this.resolveExtensions(view, downtime);
    const toClock = (atMs: number): string => formatClockBeside(atMs, view.nowMs, zoneId);
    return renderPanel(
      words.title,
      safeHtml`<form class="panel-body" method="post" action="${toDowntimePath(downtime)}">${this.renderHidden(view)}<div class="actions"><button class="button" name="action" value="finish">${words.finish}</button><button class="button button-secondary" name="action" value="extend:${half}">${words.halfHour}</button><button class="button button-secondary" name="action" value="extend:${hour}">${words.hour}</button></div>
<p class="hint">${words.will(toClock(half), toClock(hour))}${describeTaps(telling)}</p></form>`,
    );
  }

  /**
   * Draws the question about downtime whose time is over while its checks still fail (F50, design part 2 §8.2).
   *
   * @param view - who looks, and now.
   * @param downtime - the downtime.
   * @param title - what fails.
   * @param telling - whom each button tells.
   * @returns the question with its answers.
   */
  renderHeld(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    title: string,
    telling: ITapTelling | null,
  ): SafeHtml {
    const { half, hour } = this.resolveExtensions(view, downtime);
    return safeHtml`<div class="message message-bad" role="alert">${renderIcon('major')}<div class="message-body"><p><b>${title}</b></p><p>${dueWords.heldText}${describeTaps(telling)}</p>
<form method="post" action="${toDowntimePath(downtime)}">${this.renderHidden(view)}<div class="actions"><button class="button" name="action" value="extend:${half}">${words.halfHour}</button><button class="button button-secondary" name="action" value="extend:${hour}">${words.hour}</button><button class="button button-secondary" name="action" value="${finishAndReport}">${words.finishAndReport}</button></div></form></div></div>
`;
  }

  /** @returns the question before a downtime is cancelled: it cannot be brought back (F50, look guide §8.3). */
  renderCancel(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    telling: ITapTelling | null,
  ): SafeHtml {
    const text = isRunning(downtime) ? cancelWords.textRunning : cancelWords.textPlanned;
    const count = telling?.isCancelTold === true ? (telling.offer.count ?? 0) : 0;
    return renderConfirm(this.forms, {
      path: toDowntimePath(downtime),
      member: view.member,
      hiddenFields: this.changeForms.createFields(view.page, { action: 'cancel' }),
      summary: cancelWords.summary,
      question: cancelWords.question(downtime.name),
      text: count === 0 ? text : `${tellWords.downtime.cancelText(count)} ${text}`,
      buttonLabel: count === 0 ? cancelWords.button : tellWords.downtime.cancelButton(count),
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
    const scheduledUntil = Number(extendPattern.exec(action)?.[1] ?? 0);
    const telling = await this.tells.findTapTelling(view.page.id, downtime);
    if (scheduledUntil > 0) {
      if (scheduledUntil <= view.nowMs) return null;
      const said = this.sayExtended(view, scheduledUntil, telling);
      await this.content.downtimes.change(request, downtime.id, { scheduledUntil, ...said });
      return 'extended';
    }
    const move = moves.get(action);
    if (move === undefined) throw new RequestRefusedException(400);
    const [state, deed] = move;
    // Without a text, readers get the usual sentence.
    const isTellingWanted = telling === null ? undefined : isMoveTold(state, telling);
    await this.content.downtimes.update(request, downtime.id, { state, isTellingWanted });
    return deed;
  }

  /** @returns what readers get with another end, when people are told of it; nothing otherwise, since the page shows the new end. */
  private sayExtended(
    { page }: IDowntimeScreenView,
    scheduledUntil: number,
    telling: ITapTelling | null,
  ): Pick<IDowntimeChange, 'message' | 'isTellingWanted'> {
    if (telling?.isExtendTold !== true || telling.offer.count === 0) return {};
    const end = this.pageTime.formatFullMoment(scheduledUntil, page.timeZone);
    return { message: downtimeFormWords.extended(end), isTellingWanted: true };
  }

  /** @returns the two later ends. Once the planned end has passed they count from now, in whole minutes. */
  private resolveExtensions(view: IDowntimeScreenView, downtime: IDowntime): ILaterEnds {
    const nowMs = Math.ceil(view.nowMs / minuteMs) * minuteMs;
    const endMs = Math.max(downtime.scheduledUntil, nowMs);
    return { half: endMs + 30 * minuteMs, hour: endMs + 60 * minuteMs };
  }

  private renderHidden({ page, member }: IDowntimeScreenView): SafeHtml {
    const fields = this.changeForms.createFields(page);
    return safeHtml`${this.forms.renderToken(member)}${this.forms.renderHiddenFields(fields)}`;
  }
}

/** @returns whether people are told when a button moves a downtime to a state. */
function isMoveTold(state: IncidentState, telling: ITapTelling): boolean {
  if (state === IncidentState.cancelled) return telling.isCancelTold;
  return state === IncidentState.completed ? telling.isFinishTold : telling.isStartTold;
}

const { taps, tapsExtend, tapsFinish } = tellWords.downtime;

/** What is said of the buttons, by whether "Finish now" and whether more time tell people. */
const tapSentences: ReadonlyMap<string, (count: number) => string> = new Map([
  ['true true', taps],
  ['true false', tapsFinish],
  ['false true', tapsExtend],
]);

/** @returns whom "Finish now" and more time tell, behind another sentence; empty when that is nobody. */
function describeTaps(telling: ITapTelling | null): string {
  if (telling === null) return '';
  const { isExtendTold, isFinishTold, offer } = telling;
  const describe = tapSentences.get(`${String(isFinishTold)} ${String(isExtendTold)}`);
  const count = offer.count ?? 0;
  return describe === undefined || count === 0 ? '' : ` ${describe(count)}`;
}
