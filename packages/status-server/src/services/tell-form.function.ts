import { describeWill } from '../browser/tell-text.js';
import { tellWords } from '../browser/tell-words.js';
import type { ITellAudience } from '../interfaces/i-tell-audience.js';
import type { ITellChoiceState, ITellOffer } from '../interfaces/i-tell-offer.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** The name of the switch, and of the hidden field that says that the form had one. */
export const tellFields = { choice: 'isTelling', offered: 'isTellingOffered' } as const;

/**
 * Draws the one switch with which a person decides whether people are told (F50, SP-38).
 *
 * @param offer - how it stands; `null` when nobody can sign up.
 * @param state - what the form says.
 * @param label - what the switch says, where that is something else.
 * @returns the switch, which is on unless somebody turned it off; nothing when nobody can be told.
 */
export function renderTellSwitch(
  offer: ITellOffer | null,
  { isTelling = true }: Pick<ITellChoiceState, 'isTelling'>,
  label: string = tellWords.label,
): SafeHtml | string {
  if (typeof offer?.count !== 'number') return '';
  return safeHtml`<div class="tell-choice when-open"><input type="hidden" name="${tellFields.offered}" value="yes"><label class="choice"><input type="checkbox" name="${tellFields.choice}"${isTelling ? ' checked' : ''}>${label}</label></div>`;
}

/**
 * Draws the one sentence that says who will be told. Both answers are there: the style shows the one that fits the switch, also
 * without a script.
 *
 * @param offer - how it stands; `null` when nobody can sign up.
 * @param state - what the form says.
 * @returns the sentence, to stand behind another; nothing when nobody can sign up.
 */
export function renderTellSentence(
  offer: ITellOffer | null,
  state: Pick<ITellChoiceState, 'isOpenEnded'> = {},
): SafeHtml | string {
  if (offer === null) return '';
  const sentence = describeWill(offer, state);
  if (offer.count === null) return safeHtml`<span class="when-open"> ${sentence}</span>`;
  return safeHtml`<span class="when-open"><span class="when-telling" data-people aria-live="polite"> ${sentence}</span><span class="when-silent"> ${tellWords.nobodyWill}</span></span>`;
}

/**
 * Draws what the script needs to count people while somebody chooses components. A browser without a script shows nothing of it.
 *
 * @param audience - the counts; `null` when nobody can be told.
 * @returns the data.
 */
export function renderAudience(audience: ITellAudience | null): SafeHtml | string {
  return audience === null
    ? ''
    : safeHtml`<template data-audience="${JSON.stringify(audience)}"></template>`;
}

/**
 * Reads the switch of a sent form.
 *
 * @param form - the form.
 * @returns the choice; `undefined` when the form had no switch.
 */
export function readTelling(form: FormData): boolean | undefined {
  return form.has(tellFields.offered) ? form.has(tellFields.choice) : undefined;
}
