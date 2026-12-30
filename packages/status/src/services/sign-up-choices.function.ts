import { signUpFormParts } from '../constants/sign-up-form-parts.constant.js';
import { signUpWords } from '../constants/sign-up-words.constant.js';
import type { ISubscriberChoice } from '../interfaces/i-subscriber-choice.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { componentField, scopeField, someComponents, wholePage } = signUpFormParts;

/**
 * Draws the choice between the whole page and some components, on the public page and on a subscriber's own.
 *
 * @param choices - the components on the page; without any there is only the whole page.
 * @param isWholePage - whether the whole page is chosen.
 * @returns the fields. The style shows the components once "Only these" is chosen, so they need no script.
 */
export function renderChoices(
  choices: readonly ISubscriberChoice[],
  isWholePage: boolean,
): SafeHtml {
  return safeHtml`<fieldset><legend class="hidden-text">${signUpWords.scope}</legend>
<label class="choice"><input type="radio" name="${scopeField}" value="${wholePage}"${toChecked(isWholePage)}>${signUpWords.wholePage}</label>
${choices.length === 0 ? '' : renderComponents(choices, !isWholePage)}</fieldset>`;
}

/** @returns the attribute of a field that is chosen. */
function toChecked(isChosen: boolean): string {
  return isChosen ? ' checked' : '';
}

/** @returns the choice of components. */
function renderComponents(choices: readonly ISubscriberChoice[], isOpen: boolean): SafeHtml {
  const boxes = choices.map(
    ({ id, isChosen, label }) =>
      safeHtml`<label class="choice" data-status-key="sign-up:${id}"><input type="checkbox" name="${componentField}" value="${id}"${toChecked(isChosen)}>${label}</label>
`,
  );
  return safeHtml`<label class="choice"><input type="radio" name="${scopeField}" value="${someComponents}" id="only-parts"${toChecked(isOpen)}>${signUpWords.someComponents}</label>
<div class="subscribe-parts" data-status-key="sign-up-components">
${boxes}</div>`;
}
