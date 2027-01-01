import {
  buildUsualMessage,
  clockTimes,
  downtimeFormWords,
  IncidentState,
  type IReadWindow,
  type PageTimeService,
} from '@stainlex/status';

import { downtimeWords } from '../constants/downtime-words.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { personZoneWords } from '../constants/person-zone.constant.js';
import type { IDowntimeFormState } from '../interfaces/i-downtime-form-state.js';
import type { IDowntimeTold } from '../interfaces/i-downtime-telling.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import { renderDowntimeState } from './downtime-facts.function.js';
import { formatTeamTime, renderSteps } from './downtime-steps.function.js';
import { listChosenNames } from './downtime-values.function.js';
import { renderTextSlot } from './incident-preview.function.js';
import { formatPlace } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** Draws what stands beside the form of a downtime: what readers will see, and what happens next (F50, look guide §4). */
export class DowntimePreviewService {
  /**
   * @param pageTime - writes days and times.
   * @param hasTeamAlerts - whether the team is told of downtime on any channel.
   */
  constructor(
    private readonly pageTime: PageTimeService,
    private readonly hasTeamAlerts: boolean,
  ) {}

  /**
   * Draws both panels. The script of the admin keeps them in step with the form.
   *
   * @param view - the page, and the person's zone.
   * @param state - the form.
   * @param told - who is told when.
   * @returns the panels.
   */
  renderBeside(
    view: IDowntimeScreenView,
    state: IDowntimeFormState,
    told: IDowntimeTold,
  ): SafeHtml {
    const { window } = state.check.reading;
    const { zone } = view;
    const toClock = (moment: string): string =>
      this.pageTime.formatClock(Date.parse(moment), zone.zoneId);
    // What may be running already has no start to come.
    const times =
      window === null || state.check.isPerhapsRunning
        ? { start: '', end: '', team: '', before: '' }
        : {
            start: toClock(window.start.moment),
            end: toClock(window.end.moment),
            before: this.pageTime.formatClock(
              Date.parse(window.start.moment) - clockTimes.remindBeforeMs,
              zone.zoneId,
            ),
            team: formatTeamTime(
              this.pageTime,
              Date.parse(window.start.moment),
              zone.zoneId,
              view.nowMs,
            ),
          };
    const { isStarting, isEnding, isReleasing } = state.values;
    const shown = {
      ...times,
      told,
      ...{ isStarting: isStarting !== '', isEnding: isEnding !== '' },
      ...{ isReleasing: isReleasing !== '', isNew: state.downtime === null },
      zoneText: personZoneWords.short(zone.place),
    };
    return safeHtml`${this.renderPreview(view, state)}
${renderSteps(shown, this.hasTeamAlerts)}`;
  }

  /** @returns the downtime as readers will see it, with the window in the page's time. */
  private renderPreview(view: IDowntimeScreenView, state: IDowntimeFormState): SafeHtml {
    const { values, check } = state;
    const names = listChosenNames(view.components, values);
    const isNamed = values.name !== '';
    const { namePlaceholder } = incidentWords.preview;
    const { timeZone } = view.page;
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${downtimeWords.onPage}</h2><span class="small muted">${personZoneWords.short(formatPlace(timeZone))}</span></div>
<div class="panel-body"><div class="preview" data-preview>${renderDowntimeState(state.downtime?.state ?? IncidentState.scheduled)}
<p class="preview-title${isNamed ? '' : ' placeholder'}" data-slot="name" data-empty="${namePlaceholder}">${isNamed ? values.name : namePlaceholder}</p>
<p class="muted" data-window>${this.describeWindow(check.reading.window, timeZone)}</p>
${renderTextSlot(values.message === '' ? buildUsualMessage(names) : values.message)}
<p class="preview-parts"><b data-parts-shown>${names.length === 0 ? downtimeFormWords.noComponents : names.join(', ')}</b></p>
</div></div></section>`;
  }

  private describeWindow(window: IReadWindow | null, timeZone: string): string {
    return window === null
      ? downtimeFormWords.noWindow
      : this.pageTime.formatWindow(
          Date.parse(window.start.moment),
          Date.parse(window.end.moment),
          timeZone,
        );
  }
}
