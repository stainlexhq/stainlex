import { type IComponent, IncidentState, templateStates, TemplateKind } from '@stainlex/status';

import { incidentTextLimits } from '../constants/incident-text-limits.constant.js';
import { templateWords } from '../constants/template-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { ITemplateDetails } from '../interfaces/i-template-details.js';
import { readList, readText } from './sent-form.function.js';

const { errors: errorWords } = templateWords;

/**
 * Reads a sent form of a template.
 *
 * @param form - the form.
 * @param components - the components on the page now: a tick for any other is dropped.
 * @param kind - what the template is for.
 * @returns its details. The state of downtime is always scheduled, whatever was sent.
 * @throws {RequestRefusedException} 400 for a state that no form of ours offers.
 */
export function readTemplateDetails(
  form: FormData,
  components: readonly IComponent[],
  kind: TemplateKind,
): ITemplateDetails {
  const sentState =
    kind === TemplateKind.downtime ? IncidentState.scheduled : readText(form, 'state');
  const state = templateStates[kind].find((allowed) => String(allowed) === sentState);
  if (state === undefined) {
    throw new RequestRefusedException(400);
  }
  const tickedIds = new Set(readList(form, 'componentIds'));
  return {
    name: readText(form, 'name'),
    kind,
    title: readText(form, 'title'),
    body: readText(form, 'body').replaceAll('\r\n', '\n'),
    state,
    componentIds: components.filter(({ id }) => tickedIds.has(id)).map(({ id }) => id),
  };
}

/**
 * Checks the texts of a template, as the form shows them.
 *
 * @param details - the details.
 * @returns what is wrong, by the name of the field.
 */
export function checkTemplateTexts({
  name,
  title,
  body,
}: ITemplateDetails): ReadonlyMap<string, string> {
  const errors = new Map<string, string>();
  if (name === '') errors.set('name', errorWords.nameMissing);
  if (name.length > incidentTextLimits.name) errors.set('name', errorWords.nameTooLong);
  if (title === '') errors.set('title', errorWords.titleMissing);
  if (title.length > incidentTextLimits.name) errors.set('title', errorWords.titleTooLong);
  if (body === '') errors.set('body', errorWords.bodyMissing);
  if (body.length > incidentTextLimits.message) errors.set('body', errorWords.bodyTooLong);
  return errors;
}
