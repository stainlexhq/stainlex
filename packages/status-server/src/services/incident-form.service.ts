import {
  ComponentStatus,
  type IComponent,
  type IncidentState,
  type IPossibleDay,
  pageWords,
  stateByStatus,
  WindowField,
} from '@stainlex/status';

import {
  choosableImpacts,
  claimableStatuses,
  componentsInSight,
  componentsInWideSight,
  openIncidentStates,
} from '../constants/incident-choices.constant.js';
import { incidentTextLimits } from '../constants/incident-text-limits.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IFormEnd } from '../interfaces/i-form-end.js';
import type { ITextField } from '../interfaces/i-form-field.js';
import type { IIncidentFormNotes } from '../interfaces/i-incident-form-notes.js';
import type { IIncidentFormState } from '../interfaces/i-incident-form-state.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { ITypedTime } from '../interfaces/i-typed-time.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import type { ChangeFormService } from './change-form.service.js';
import { renderTextSlot } from './incident-preview.function.js';
import { renderComponentFilter } from './component-filter.function.js';
import { isComponentStatus, toPartField, toSeenFields } from './incident-values.function.js';
import { describeZone } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { fields: labels } = incidentWords;
const operational = String(ComponentStatus.operational);

/** @returns names in a sentence, such as `Payments API, Webhooks and Dashboard`. */
function formatNames(names: readonly string[]): string {
  return new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(names);
}

/** @returns the component whose list has the focus while something is wrong with the components; `undefined` for none. */
function findFirstToMend(
  error: string | undefined,
  components: readonly IComponent[],
): IComponent | undefined {
  return error === undefined ? undefined : components[0];
}

/** Draws the fields of the forms about an incident (F50, look guide §6). None needs a script. */
export class IncidentFormService {
  /**
   * @param forms - draws the fields every form of the admin has.
   * @param changeForms - makes what every change carries.
   */
  constructor(
    private readonly forms: AdminFormService,
    private readonly changeForms: ChangeFormService,
  ) {}

  /**
   * Draws what a form sends without showing it: who sends it, which change it is, what it held at first and how a typed
   * time was read.
   *
   * @param view - who looks, and the page.
   * @param state - the form.
   * @param others - more fields, such as what the form does.
   * @returns the fields.
   */
  renderHidden(
    { page, member, zone }: IIncidentScreenView,
    { seen, notes, seenRevision }: IIncidentFormState,
    others: Readonly<Record<string, string>>,
  ): SafeHtml {
    const fields = this.changeForms.createFields(
      { ...page, revision: seenRevision },
      { ...toSeenFields(seen), zone: zone.zoneId, readBack: notes.readBack, ...others },
    );
    return safeHtml`${this.forms.renderToken(member)}${this.forms.renderHiddenFields(fields)}`;
  }

  /** @returns the field for the title. */
  renderName({ values, notes }: IIncidentFormState): SafeHtml {
    const field = { name: 'name', label: labels.name, value: values.name, isRequired: true };
    const isFirst = values.name === '';
    return this.forms.renderTextField(
      this.withError({ ...field, isFirst, maxLength: incidentTextLimits.name }, notes),
    );
  }

  /**
   * Draws the field for a text that readers get.
   *
   * @param state - the form.
   * @param label - what to write.
   * @param rowCount - how many lines it shows.
   * @returns the field.
   */
  renderMessage(
    { values, notes }: IIncidentFormState,
    label: string = labels.message,
    rowCount = 4,
  ): SafeHtml {
    const { message: maxLength } = incidentTextLimits;
    const field = { name: 'message', label, hint: labels.messageHint };
    return this.forms.renderTextArea(
      this.withError(
        { ...field, value: values.message, maxLength, isRequired: true, rowCount },
        notes,
      ),
    );
  }

  /** @returns the states to choose from; without the end, when the form asks for that in another way. */
  renderState(
    { values }: IIncidentFormState,
    states: readonly IncidentState[] = openIncidentStates,
  ): SafeHtml {
    return this.forms.renderSegments({
      name: 'state',
      label: labels.state,
      options: states.map((state) => ({ value: state, label: incidentWords.states[state] ?? '' })),
      chosen: [values.state],
    });
  }

  /** @returns the list of how bad a person can say it is. */
  renderImpact({ values }: IIncidentFormState): SafeHtml {
    return this.forms.renderSelect({
      name: 'impact',
      label: labels.impact,
      options: [
        { value: '', label: labels.impactWorkedOut },
        ...choosableImpacts.map((impact) => ({ value: impact, label: pageWords.impacts[impact] })),
      ],
      chosen: [values.impact],
    });
  }

  /**
   * Draws a list with the statuses for each component: those with one first, the others folded away.
   *
   * @param view - the components.
   * @param state - the form. A component the incident names already cannot be unnamed, so its list does not offer it.
   * @returns the group; nothing for a page without components.
   */
  renderParts({ components }: IIncidentScreenView, state: IIncidentFormState): SafeHtml | string {
    const { values, seen, notes } = state;
    const isNamed = ({ id }: IComponent): boolean =>
      values.statuses.has(id) || seen.statuses.has(id);
    const named = components.filter(isNamed);
    const others = components.filter((one) => !isNamed(one) && one.archivedAt === null);
    if (named.length + others.length === 0) {
      return '';
    }
    const error = notes.errors.get('parts');
    const focused = findFirstToMend(error, [...named, ...others]);
    const renderPairs = (some: readonly IComponent[]): SafeHtml =>
      safeHtml`${some.map((one) => this.renderPart(one, state, components.indexOf(one), one === focused))}`;
    // While nothing is chosen a few are in sight, so that the message stays near on a phone too.
    const inSight = named.length > 0 ? named : others.slice(0, componentsInSight);
    const folded = named.length > 0 ? others : others.slice(componentsInSight);
    const summary = named.length > 0 ? labels.addPart : labels.moreParts(folded.length);
    const isAllShownWide = named.length === 0 && others.length <= componentsInWideSight;
    const more = this.renderFolded(
      summary,
      isAllShownWide,
      folded.length === 0 ? null : renderPairs(folded),
    );
    return safeHtml`<fieldset${error === undefined ? '' : safeHtml` aria-describedby="parts-error"`} data-filter-scope><legend class="label">${labels.parts}</legend>
${renderComponentFilter(named.length + others.length)}${renderPairs(inSight)}${more}${this.renderError('parts', error)}</fieldset>`;
  }

  /** @returns components that are folded away; on a wide screen they can be shown all the same. */
  private renderFolded(
    summary: string,
    isShownWide: boolean,
    pairs: SafeHtml | null,
  ): SafeHtml | string {
    return pairs === null
      ? ''
      : safeHtml`<details class="form-more${isShownWide ? ' form-more-narrow' : ''}"><summary class="hint">${renderIcon('chevron')}${summary}</summary>
${pairs}</details>`;
  }

  /**
   * Says what happens to the components when the incident is resolved. The style shows it instead of the lists then.
   *
   * @param view - the components.
   * @param state - the form.
   * @returns the sentence; nothing when none is in trouble.
   */
  renderReleasedParts(
    { components }: IIncidentScreenView,
    { seen }: IIncidentFormState,
  ): SafeHtml | string {
    const names = components
      .filter(({ id }) => (seen.statuses.get(id) ?? operational) !== operational)
      .map(({ name }) => name);
    return names.length === 0
      ? ''
      : safeHtml`<p class="hint when-resolved">${incidentWords.update.resolvedParts(formatNames(names))}</p>`;
  }

  /** @returns one component with the list of its statuses, and its place on the page for the preview. */
  private renderPart(
    { id, name }: IComponent,
    { values, seen }: IIncidentFormState,
    place: number,
    hasFocus: boolean,
  ): SafeHtml {
    const chosen = values.statuses.get(id) ?? '';
    // A status that only planned downtime gives, where something else gave it to an incident.
    const other = isComponentStatus(chosen) && !claimableStatuses.includes(chosen) ? [chosen] : [];
    const statuses = [...claimableStatuses, ...other];
    const notAffected = seen.statuses.has(id)
      ? ''
      : safeHtml`<option value="">${labels.notAffected}</option>`;
    const options = statuses.map(
      (status) =>
        safeHtml`<option value="${status}"${String(status) === chosen ? safeHtml` selected` : ''} data-state="${stateByStatus[status]}">${pageWords.statuses[status].label}</option>`,
    );
    const field = toPartField(id);
    return safeHtml`<div class="pair" data-filter-item="${name}"><label for="${field}">${name}</label><select class="input" id="${field}" name="${field}" data-part="${name}" data-place="${place}"${hasFocus ? ' autofocus' : ''}>${notAffected}${options}</select></div>
`;
  }

  /**
   * Draws the two fields of a typed time (F50, look guide §8.1).
   *
   * @param prefix - which time it is; the names of its fields begin with it.
   * @param dateLabel - what the date is, with an example.
   * @param typed - what was typed.
   * @param notes - what is wrong with it, or the question about it.
   * @returns the fields.
   */
  renderTime(
    prefix: 'start' | 'end',
    dateLabel: string,
    typed: ITypedTime,
    notes: IIncidentFormNotes,
  ): SafeHtml {
    const [dateName, timeName] = [`${prefix}Date`, `${prefix}Time`];
    const isAsked =
      notes.question?.field === (prefix === 'start' ? WindowField.date : WindowField.endDate);
    const dateError = isAsked ? notes.question?.fieldText : notes.errors.get(dateName);
    const timeError = notes.errors.get(timeName);
    return safeHtml`<div><div class="field-row field-row-two">${this.renderTimeField(dateName, dateLabel, typed.dateText, dateError)}${this.renderTimeField(timeName, labels.at, typed.timeText, timeError)}</div>${this.renderError(dateName, dateError)}${this.renderError(timeName, timeError)}${isAsked && notes.question !== null ? this.renderQuestion(prefix, notes.question.text, notes.question.days) : ''}</div>`;
  }

  /**
   * Draws one field of a typed time. It is plain text: a browser's own date field has the device's format.
   *
   * @param name - the name it is sent by.
   * @param label - what to type, with an example.
   * @param value - what was typed.
   * @param error - what is wrong with it.
   * @returns the field; its error is drawn by {@link renderError}.
   */
  renderTimeField(name: string, label: string, value: string, error?: string): SafeHtml {
    const invalid =
      error === undefined
        ? ''
        : safeHtml` aria-describedby="${name}-error" aria-invalid="true" autofocus`;
    return safeHtml`<div><label class="sub-label" for="${name}">${label}</label><input class="input" id="${name}" name="${name}" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="${incidentTextLimits.time}" value="${value}"${invalid}></div>`;
  }

  /**
   * Draws the question about a date with two readings.
   *
   * @param prefix - which date it is; the answer is sent as this with `Day`.
   * @param text - the question.
   * @param days - the days to choose from.
   * @returns the question.
   */
  renderQuestion(prefix: string, text: string, days: readonly IPossibleDay[]): SafeHtml {
    const choices = days.map(
      ({ day, label }) =>
        safeHtml`<label class="choice"><input type="radio" name="${prefix}Day" value="${day}" required>${label}</label>`,
    );
    return safeHtml`<div class="message message-ask">${renderIcon('degraded')}<fieldset class="message-body"><legend><b>${text}</b></legend><div>${choices}</div></fieldset></div>`;
  }

  /** @returns whose time the fields take, and room for what the script understood while somebody types. */
  renderZone({ zone }: IIncidentScreenView): SafeHtml {
    return safeHtml`<p class="hint">${describeZone(zone)}. <span data-read-back aria-live="polite"></span></p>`;
  }

  /** @returns the text of the message as readers will see it, inside the form. */
  renderTextPreview({ values }: IIncidentFormState): SafeHtml {
    return safeHtml`<div><p class="sub-label">${incidentWords.readersSee}</p><div class="preview" data-preview>${renderTextSlot(values.message)}</div>${this.renderPreviewButton()}</div>`;
  }

  /**
   * Draws the button that shows the preview again. Only a browser without scripts has it, where the preview cannot follow
   * the typing.
   *
   * @returns the button.
   */
  renderPreviewButton(): SafeHtml {
    return safeHtml`<noscript><button class="button button-secondary preview-button" name="isPreview" value="yes" formnovalidate>${incidentWords.readersSeeNow}</button></noscript>`;
  }

  /**
   * Draws the end of a form: what will happen and the button; or first the question whether a typed time was read right.
   *
   * @param notes - what the form says.
   * @param end - the words.
   * @returns the end of the form.
   */
  renderEnd({ isTimeAsked, readBack }: IIncidentFormNotes, end: IFormEnd): SafeHtml {
    const { confirm } = incidentWords;
    const question = isTimeAsked
      ? safeHtml`<div class="message message-ask">${renderIcon('degraded')}<div class="message-body"><p><b>${confirm.title(readBack)}</b> ${confirm.text}</p></div></div>`
      : '';
    const buttonClass = end.isSecondary === true ? 'button button-secondary' : 'button';
    const button = safeHtml`<button class="${buttonClass}"${isTimeAsked ? safeHtml` autofocus` : ''}>${isTimeAsked ? end.confirmLabel : end.buttonLabel}</button>`;
    const buttons =
      end.wayOut === undefined
        ? button
        : safeHtml`<div class="actions">${end.wayOut}${button}</div>`;
    return safeHtml`<div class="form-send">${question}<div class="form-send-text">${end.tellSwitch ?? ''}<p>${end.consequence}</p></div>${buttons}</div>`;
  }

  /** @returns the error under a field; nothing when there is none. */
  renderError(name: string, error: string | undefined): SafeHtml | string {
    return error === undefined
      ? ''
      : safeHtml`<p class="field-error" id="${name}-error">${renderIcon('major')}<span>${error}</span></p>`;
  }

  private withError(field: ITextField, { errors }: IIncidentFormNotes): ITextField {
    const error = errors.get(field.name);
    return error === undefined ? field : { ...field, error };
  }
}
