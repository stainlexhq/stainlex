import type { IIncident } from '@stainlex/status';

import { incidentTextLimits } from '../constants/incident-text-limits.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentDeletion } from '../interfaces/i-incident-deletion.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { AdminFormService } from './admin-form.service.js';
import type { ChangeFormService } from './change-form.service.js';
import { renderConfirm } from './confirm-form.function.js';
import { isPublicIncident, toIncidentPath } from './incident-facts.function.js';
import type { SafeHtml } from './safe-html.function.js';

const { delete: words } = incidentWords;

/**
 * Draws the questions before something leaves the page (F50, look guide §8.3): an incident, for which its title is asked, and its
 * postmortem.
 */
export class IncidentDeletionService {
  /**
   * @param forms - draws the field.
   * @param changeForms - makes what every change carries.
   */
  constructor(
    private readonly forms: AdminFormService,
    private readonly changeForms: ChangeFormService,
  ) {}

  /**
   * Draws the question before a postmortem is taken back, folded away until somebody wants it. It needs no fresh sign-in, as
   * correcting it needs none: a text that should not be there must go quickly, and the change log keeps it.
   *
   * @param view - who looks, and the page.
   * @param incident - the incident.
   * @returns the question; nothing for somebody who may not change anything.
   */
  renderWithdrawal(
    { isEditor, member, page }: IIncidentScreenView,
    incident: IIncident,
  ): SafeHtml | string {
    if (!isEditor) return '';
    const { button, question, summary, will } = incidentWords.postmortem.withdraw;
    return renderConfirm(this.forms, {
      ...{ path: toIncidentPath(incident), member, summary, question, text: will },
      hiddenFields: this.changeForms.createFields(page, { action: 'withdrawPostmortem' }),
      ...{ buttonLabel: button, isOpen: false, isRecentSignInNeeded: false },
    });
  }

  /**
   * Draws the question, folded away until somebody wants it.
   *
   * @param view - who looks, and the page.
   * @param incident - the incident. A draft is dismissed instead.
   * @param deletion - what was typed, when the question was answered already.
   * @returns the question; nothing for somebody who may not delete it.
   */
  renderDeletion(
    { isEditor, member, page }: IIncidentScreenView,
    incident: IIncident,
    deletion?: IIncidentDeletion,
  ): SafeHtml | string {
    if (!isEditor || !isPublicIncident(incident)) {
      return '';
    }
    const { typedName, error } = deletion ?? { typedName: '' };
    return renderConfirm(this.forms, {
      path: toIncidentPath(incident),
      member,
      hiddenFields: this.changeForms.createFields(page, { action: 'delete' }),
      summary: words.summary,
      question: words.question(incident.name),
      text: `${words.will} ${incident.isBackfilled ? words.uptimeChanges : words.uptimeStays}`,
      field: this.forms.renderTextField({
        ...{ name: 'typedName', label: words.typeName, value: typedName },
        // Room for spaces somebody pastes with it.
        ...{ maxLength: 2 * incidentTextLimits.name, isRequired: true },
        ...(error === undefined ? {} : { error }),
      }),
      buttonLabel: words.button,
      isOpen: deletion !== undefined,
    });
  }
}
