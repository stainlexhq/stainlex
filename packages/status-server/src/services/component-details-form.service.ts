import {
  ChangeRefusal,
  ChangeRefusedException,
  ChangeTargetKind,
  type IComponent,
  TargetMissingException,
} from '@stainlex/status';

import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import { componentWords } from '../constants/component-words.constant.js';
import type { IComponentDetails } from '../interfaces/i-component-details.js';
import type { IComponentDetailsReading } from '../interfaces/i-component-details-reading.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { ITextField } from '../interfaces/i-form-field.js';
import { checkComponentTexts } from './check-component-texts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readOptionalText, readText } from './sent-form.function.js';
import { formatTypedDay, readPastDay } from './typed-day.function.js';

const { errors: errorWords, fields: labels } = componentWords;

/** The words for each refusal of the first day. */
const dayErrors: ReadonlyMap<ChangeRefusal, string> = new Map([
  [ChangeRefusal.startDateAfterDowntime, errorWords.dayAfterDowntime],
  [ChangeRefusal.momentOutOfRange, errorWords.yearOutOfRange],
]);

/** Draws and reads the fields of a component and of a group (F50, SP-9, SP-11, SP-12, SP-24). */
export class ComponentDetailsFormService {
  /** @param tools - what the screens of the components work with. */
  constructor(private readonly tools: IComponentScreenTools) {}

  /**
   * Turns a component into what its form shows.
   *
   * @param component - the component.
   * @returns the values of the fields.
   */
  toDetails({
    name,
    description,
    groupId,
    startDate,
    isUptimeShown,
  }: IComponent): IComponentDetails {
    return {
      name,
      description: description ?? '',
      groupId: groupId ?? '',
      startDate: startDate === null ? '' : formatTypedDay(startDate),
      isUptimeShown,
    };
  }

  /**
   * Draws the field for a name.
   *
   * @param value - the name.
   * @param error - what is wrong with it.
   * @param name - the name of the field itself, where a screen has two such forms: an id stands once on a screen.
   * @returns the field.
   */
  renderName(value: string, error?: string, name = 'name'): SafeHtml {
    const field = { name, label: labels.name, value, maxLength: componentTextLimits.name };
    return this.renderText({ ...field, isRequired: true }, error);
  }

  /**
   * Draws the field for a description.
   *
   * @param value - the description.
   * @param error - what is wrong with it.
   * @returns the field.
   */
  renderDescription(value: string, error?: string): SafeHtml {
    const field = { name: 'description', label: labels.description, value, isRequired: false };
    return this.renderText(
      { ...field, maxLength: componentTextLimits.description, hint: labels.descriptionHint },
      error,
    );
  }

  /**
   * Draws the list of the groups.
   *
   * @param view - the groups as they are.
   * @param groupId - the chosen one; empty for none.
   * @param error - what is wrong with it.
   * @returns the list; nothing while there is no group.
   */
  renderGroup(
    { groups }: IComponentScreenView,
    groupId: string,
    error?: string,
  ): SafeHtml | string {
    if (groups.length === 0 && error === undefined) {
      return '';
    }
    return this.tools.forms.renderSelect({
      name: 'groupId',
      label: labels.group,
      options: [
        { value: '', label: labels.noGroup },
        ...groups.map(({ id, name }) => ({ value: id, label: name })),
      ],
      chosen: [groupId],
      ...(error === undefined ? {} : { error }),
    });
  }

  /**
   * Draws all fields of a component but its status.
   *
   * @param view - the groups as they are.
   * @param details - the values.
   * @param errors - what is wrong, by the name of the field.
   * @returns the parts of the form.
   */
  renderSections(
    view: IComponentScreenView,
    details: IComponentDetails,
    errors: ReadonlyMap<string, string>,
  ): readonly SafeHtml[] {
    const startDate: ITextField = {
      name: 'startDate',
      label: labels.startDate,
      value: details.startDate,
      maxLength: componentTextLimits.day,
      isRequired: false,
      hint: labels.startDateHint,
    };
    const uptime = {
      name: 'isUptimeShown',
      label: labels.uptimeShown,
      isOn: details.isUptimeShown,
    };
    return [
      safeHtml`${this.renderName(details.name, errors.get('name'))}${this.renderDescription(details.description, errors.get('description'))}${this.renderGroup(view, details.groupId, errors.get('groupId'))}`,
      safeHtml`${this.tools.forms.renderSwitch(uptime)}${this.renderText(startDate, errors.get('startDate'))}`,
    ];
  }

  /**
   * Reads a sent form with the details of a component.
   *
   * @param form - the form.
   * @param timeZone - the page's time zone, for the first day that counts.
   * @returns the values as sent and as the page has them, and what is wrong with them.
   */
  readDetails(form: FormData, timeZone: string): IComponentDetailsReading {
    const details: IComponentDetails = {
      name: readText(form, 'name'),
      description: readText(form, 'description'),
      groupId: readText(form, 'groupId'),
      startDate: readText(form, 'startDate'),
      isUptimeShown: form.has('isUptimeShown'),
    };
    const nowMs = this.tools.clock.now().getTime();
    const { day, error } = readPastDay(details.startDate, nowMs, timeZone);
    const { name, description, isUptimeShown } = details;
    const errors = new Map(checkComponentTexts(name, description));
    if (error !== undefined) {
      errors.set('startDate', error);
    }
    const fields = {
      name,
      description: readOptionalText(form, 'description'),
      groupId: readOptionalText(form, 'groupId'),
      startDate: day,
      isUptimeShown,
    };
    return { details, fields, errors };
  }

  /**
   * Finds the field a refused change is about.
   *
   * @param error - what the write threw.
   * @returns what is wrong, by the name of the field; nothing when no field of the form can mend it.
   */
  readRefusal(error: unknown): ReadonlyMap<string, string> {
    if (
      error instanceof TargetMissingException &&
      error.targetKind === ChangeTargetKind.componentGroup
    ) {
      return new Map([['groupId', errorWords.groupGone]]);
    }
    const dayError =
      error instanceof ChangeRefusedException ? dayErrors.get(error.refusal) : undefined;
    return new Map(dayError === undefined ? [] : [['startDate', dayError]]);
  }

  private renderText(field: ITextField, error: string | undefined): SafeHtml {
    return this.tools.forms.renderTextField(error === undefined ? field : { ...field, error });
  }
}
