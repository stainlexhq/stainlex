import { incidentWords } from '../constants/incident-words.constant.js';
import { personZoneWords } from '../constants/person-zone.constant.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { IIncidentReport } from '../interfaces/i-incident-report.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { IIncidentTimesReading } from '../interfaces/i-incident-times-reading.js';
import type { ISentIncidentForm } from '../interfaces/i-sent-incident-form.js';
import { renderIcon } from './admin-icon.function.js';
import type { IncidentFormService } from './incident-form.service.js';
import { describeValues, renderMarkTemplates, renderPreview } from './incident-preview.function.js';
import type { IncidentTimesService } from './incident-times.service.js';
import { checkMessage, checkName, listConcernedIds } from './incident-values.function.js';
import { formatPlace } from './incident-time.function.js';
import { renderZoneData } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import type { TellChoiceService } from './tell-choice.service.js';
import { renderAudience, renderTellSentence, renderTellSwitch } from './tell-form.function.js';

const { report: words, fields: labels } = incidentWords;

/**
 * The form that puts an incident on the page, with what readers will see beside it (F50, design appendix §D, screen 2). The
 * screen of a draft uses it too, for another text.
 */
export class IncidentReportFormService {
  /**
   * @param fields - draws the fields.
   * @param times - reads the typed times.
   * @param tells - knows who will be told.
   */
  constructor(
    private readonly fields: IncidentFormService,
    private readonly times: IncidentTimesService,
    private readonly tells: Pick<TellChoiceService, 'findAudience' | 'findOffer'>,
  ) {}

  /**
   * Draws the form and the preview.
   *
   * @param view - who looks, and the page.
   * @param report - the form.
   * @returns both, side by side where there is room. On a phone the preview stands above the button, so that nobody
   *   publishes what they have not passed.
   */
  async renderReport(view: IIncidentScreenView, report: IIncidentReport): Promise<SafeHtml> {
    const { path, state, action = 'report', wayOut, draft = '' } = report;
    const componentIds = listConcernedIds(state);
    const offer = await this.tells.findOffer(view.page.id, componentIds);
    const isOpenEnded = componentIds.length === 0 && view.components.length > 0;
    const end = {
      tellSwitch: safeHtml`${renderTellSwitch(offer, state.values)}${renderAudience(await this.tells.findAudience(view.page.id))}`,
      consequence: safeHtml`${incidentWords.soon}${renderTellSentence(offer, { isOpenEnded })}<span class="when-none"> ${words.nothingAffected}</span>`,
      buttonLabel: words.publish,
      confirmLabel: incidentWords.confirm.publish,
      ...(wayOut === undefined ? {} : { wayOut }),
    };
    return safeHtml`<form class="columns report" method="post" action="${path}" autocomplete="off" data-incident${renderZoneData(view)}${draft}>
<div class="panel report-fields">
${this.fields.renderHidden(view, state, { action })}
<div class="form-section">
${this.fields.renderName(state)}
${this.fields.renderParts(view, state)}
</div>
<div class="form-section">
<div class="when-open">${this.fields.renderState(state)}</div>
${this.fields.renderMessage(state)}
</div>
${this.renderWhen(view, state)}
</div>
<section class="panel report-preview"><div class="panel-header"><h2 class="panel-title">${incidentWords.readersSee}</h2><span class="small muted">${personZoneWords.short(formatPlace(view.page.timeZone))}</span></div>
<div class="panel-body"><div class="preview" data-preview>${renderPreview(describeValues(view, state.values, this.times.readStart(state.values, view)))}</div>${renderMarkTemplates()}${this.fields.renderPreviewButton()}</div>
</section>
<div class="panel report-send">
${this.fields.renderEnd(state.notes, end)}
</div>
</form>`;
  }

  /**
   * Checks what a report needs.
   *
   * @param sent - the form.
   * @param view - the person's zone, in which times are typed, and the page's.
   * @returns the times, and everything that is wrong or asked.
   */
  checkReport(sent: ISentIncidentForm, view: IIncidentScreenView): IIncidentTimesReading {
    const reading = this.times.readTimes(sent, view);
    const errors = new Map([
      ...checkName(sent.values),
      ...checkMessage(sent.values),
      ...reading.errors,
    ]);
    // One thing after the other: first what is wrong, then whether a time was read right.
    return { ...reading, errors, isTimeAsked: reading.isTimeAsked && errors.size === 0 };
  }

  /** @returns when it was, folded away until somebody has use for it or something about it needs an answer. */
  private renderWhen(view: IIncidentScreenView, { values, notes }: IIncidentFormState): SafeHtml {
    const isTimeWrong = [...notes.errors.keys()].some((name) => /^(start|end)/.test(name));
    const isOpen = [values.isOver, isTimeWrong, notes.question !== null, notes.isTimeAsked].some(
      Boolean,
    );
    return safeHtml`<details class="form-section form-more"${isOpen ? safeHtml` open` : ''}><summary>${renderIcon('chevron')}${words.earlier}</summary>
<div class="form-more-body">
<div>${this.fields.renderTime('start', labels.startedOn, values.start, notes)}${this.fields.renderZone(view)}</div>
<div><label class="choice"><input type="checkbox" name="isOver" value="yes"${values.isOver ? safeHtml` checked` : ''}>${words.isOver}</label>
<p class="hint">${words.nobodyTold}</p></div>
<div class="when-over">${this.fields.renderTime('end', labels.endedOn, values.end, notes)}</div>
</div></details>`;
  }
}
