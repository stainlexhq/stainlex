import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentCorrection } from '../interfaces/i-incident-correction.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import { renderPanel, toIncidentPath } from './incident-facts.function.js';
import type { IncidentFormService } from './incident-form.service.js';
import { formatClockBeside } from './incident-time.function.js';
import { renderZoneData } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { fields: labels, update: words } = incidentWords;

/** Draws the form that corrects an update, or the name, the start and the impact of an incident (F50, SP-33, SP-37). */
export class IncidentCorrectionFormService {
  /** @param fields - draws the fields. */
  constructor(private readonly fields: IncidentFormService) {}

  /**
   * Draws the form.
   *
   * @param correction - what is corrected.
   * @param state - the values, and what is said about them.
   * @returns the panel.
   */
  renderForm(correction: IIncidentCorrection, state: IIncidentFormState): SafeHtml {
    const { view, incident, update } = correction;
    const path = toIncidentPath(incident);
    const isDetails = update === null;
    const end = {
      consequence: isDetails ? words.detailsWill : words.editWill,
      buttonLabel: state.isConflict ? words.saveAnyway : words.save,
      confirmLabel: incidentWords.confirm.save,
      wayOut: safeHtml`<a class="button button-quiet" href="${path}">${state.isConflict ? words.leaveChangeOut : words.keepAsItIs}</a>`,
    };
    const hidden = { action: 'correct', updateId: update?.id ?? '' };
    return renderPanel(
      this.describeTitle(correction),
      safeHtml`<form method="post" action="${path}" autocomplete="off" data-incident${renderZoneData(view)}>
${this.fields.renderHidden(view, state, hidden)}
<div class="form-section">${isDetails ? this.renderDetails(correction, state) : this.renderUpdate(correction, state)}</div>
${this.fields.renderEnd(state.notes, end)}
</form>`,
    );
  }

  private describeTitle({ view, incident, update }: IIncidentCorrection): string {
    return update === null
      ? words.detailsTitle
      : words.editTitle(formatClockBeside(update.displayAt, incident.startedAt, view.zone.zoneId));
  }

  /** @returns the fields of the incident itself. */
  private renderDetails(correction: IIncidentCorrection, state: IIncidentFormState): SafeHtml {
    return safeHtml`${this.fields.renderName(state)}
${this.renderTime(correction, state, labels.startedOn)}
${this.fields.renderImpact(state)}`;
  }

  /** @returns the fields of an update. */
  private renderUpdate(correction: IIncidentCorrection, state: IIncidentFormState): SafeHtml {
    return safeHtml`${this.fields.renderMessage(state)}
${this.fields.renderTextPreview(state)}
${this.renderTime(correction, state, labels.postedOn)}`;
  }

  private renderTime(
    { view }: IIncidentCorrection,
    { values, notes }: IIncidentFormState,
    dateLabel: string,
  ): SafeHtml {
    return safeHtml`<div>${this.fields.renderTime('start', dateLabel, values.start, notes)}${this.fields.renderZone(view)}</div>`;
  }
}
