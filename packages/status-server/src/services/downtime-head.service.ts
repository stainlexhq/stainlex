import {
  type DowntimeWindowService,
  formatWindow,
  type IDowntime,
  IncidentState,
  type PageTimeService,
} from '@stainlex/status';

import { formatLength } from '../browser/format-length.js';
import { downtimeWords } from '../constants/downtime-words.constant.js';
import { tellWords } from '../browser/tell-words.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import { isEnded, isRunning, toDowntimePath, toShownWindow } from './downtime-facts.function.js';
import type { DowntimeTapService } from './downtime-tap.service.js';
import type { DowntimeTellService } from './downtime-tell.service.js';
import { formatClockBeside } from './incident-time.function.js';
import { describeZoneInSentence } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { head: words, change: changeWords, add: addWords } = downtimeWords;

/** Draws the head of the screen of one downtime: when it is, and the buttons beside its name (F50, look guide §4). */
export class DowntimeHeadService {
  /**
   * @param windows - says when it is in other zones.
   * @param pageTime - writes days and times.
   * @param taps - draws the button that starts it.
   * @param tells - says whom that button tells.
   */
  constructor(
    private readonly windows: DowntimeWindowService,
    private readonly pageTime: PageTimeService,
    private readonly taps: DowntimeTapService,
    private readonly tells: Pick<DowntimeTellService, 'findTapTelling'>,
  ) {}

  /**
   * Says when a downtime is, in the person's time first.
   *
   * @param view - the person's zone, and now.
   * @param downtime - the downtime.
   * @returns the lines under its name.
   */
  async renderNote(view: IDowntimeScreenView, downtime: IDowntime): Promise<SafeHtml> {
    if (isRunning(downtime)) {
      return this.renderRunningNote(view, downtime);
    }
    const { state } = downtime;
    const window = toShownWindow(downtime);
    const windowText = formatWindow(this.pageTime, window, view.zone.zoneId, view.nowMs);
    const planned = state === IncidentState.cancelled ? words.wasPlanned(windowText) : windowText;
    return safeHtml`<p class="big">${planned}</p><p class="muted">${this.describeZones(view, window)}${describeEnd(downtime)}${await this.describeStart(view, downtime)}</p>`;
  }

  /** @returns whom "Start now" tells, behind another sentence; empty for a reader, and when that is nobody. */
  private async describeStart(
    { isEditor, page }: IDowntimeScreenView,
    downtime: IDowntime,
  ): Promise<string> {
    if (!isEditor || isEnded(downtime)) return '';
    const telling = await this.tells.findTapTelling(page.id, downtime);
    const count = telling?.isStartTold === true ? (telling.offer.count ?? 0) : 0;
    return count === 0 ? '' : ` ${tellWords.downtime.startWill(count)}`;
  }

  /**
   * Draws the buttons beside the name: what comes next, one press away.
   *
   * @param view - who looks. A reader gets none.
   * @param downtime - the downtime.
   * @returns the buttons.
   */
  renderActions(view: IDowntimeScreenView, downtime: IDowntime): SafeHtml | null {
    if (!view.isEditor) {
      return null;
    }
    if (isEnded(downtime)) {
      return safeHtml`<a class="button button-secondary" href="/downtime/new">${addWords.title}</a>`;
    }
    const start = isRunning(downtime) ? '' : this.taps.renderStart(view, downtime);
    return safeHtml`${start}<a class="button button-secondary" href="${toDowntimePath(downtime)}?edit=details">${changeWords.link}</a>`;
  }

  private renderRunningNote(view: IDowntimeScreenView, downtime: IDowntime): SafeHtml {
    const { nowMs } = view;
    const { zoneId } = view.zone;
    const { scheduledUntil, startedAt } = downtime;
    const end = formatClockBeside(scheduledUntil, nowMs, zoneId);
    const isOver = scheduledUntil <= nowMs;
    const endsIn = downtime.steps.end.isOn ? words.endsByItselfIn : words.endsIn;
    const ends = isOver ? words.wasToEnd(end) : endsIn(end, formatLength(scheduledUntil - nowMs));
    const started = words.started(formatClockBeside(startedAt, nowMs, zoneId));
    const now = isOver ? `. ${words.itIs(this.pageTime.formatClock(nowMs, zoneId))}` : '';
    return safeHtml`<p class="big">${ends}</p><p class="muted">${started}${now}, ${describeZoneInSentence(view.zone)}.</p>`;
  }

  private describeZones(
    { zone, page }: IDowntimeScreenView,
    [startMs, endMs]: readonly [number, number],
  ): string {
    const elsewhere = this.windows.describeElsewhere(startMs, endMs, zone.zoneId, page.timeZone);
    return `${words.zone(describeZoneInSentence(zone))} ${elsewhere}`;
  }
}

/** @returns how a completed downtime went: how long it lasted, or that nobody ever started it. */
function describeEnd(downtime: IDowntime): string {
  if (downtime.state !== IncidentState.completed) {
    return '';
  }
  const [startMs, endMs] = toShownWindow(downtime);
  return downtime.steps.start.doneAt === null
    ? ` ${words.neverStarted}`
    : ` ${words.lasted(formatLength(endMs - startMs))}.`;
}
