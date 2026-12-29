import { apiScreenWords as words } from '../constants/api-screen-words.constant.js';
import type { IApiField } from '../interfaces/i-api-field.js';
import { renderIcon } from './admin-icon.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws a text of the document, whose names stand in backticks.
 *
 * @param text - the text.
 * @returns the text, with each name as code.
 */
export function renderApiText(text: string): SafeHtml {
  const parts = text.split('`');
  return safeHtml`${parts.map((part, index) =>
    index % 2 === 0 ? safeHtml`${part}` : safeHtml`<code class="api-code">${part}</code>`,
  )}`;
}

/**
 * Draws lines of code that scroll sideways.
 *
 * @param code - the code.
 * @param label - what it is, for whoever hears the page.
 * @returns the code, which the keyboard can reach and scroll.
 */
export function renderApiCode(code: string, label: string): SafeHtml {
  return safeHtml`<pre class="code-text" tabindex="0" role="region" aria-label="${label}">${code}</pre>`;
}

/**
 * Draws a command to copy. Its button is there with the script only.
 *
 * @param command - the command.
 * @param label - what it does, for whoever hears the page.
 * @returns the command and its button.
 */
export function renderApiCommand(command: string, label: string): SafeHtml {
  return safeHtml`<div class="api-command">${renderApiCode(command, label)}<button class="button button-secondary button-small" type="button" data-copy hidden>${words.copy}</button></div>`;
}

/**
 * Draws the fields of a body or an answer.
 *
 * @param fields - the fields.
 * @param isOpen - whether the fields inside these are in sight; they are folded away otherwise.
 * @returns the list.
 */
export function renderApiFields(fields: readonly IApiField[], isOpen = false): SafeHtml {
  return safeHtml`<ul class="api-fields">${fields.map((field) => renderField(field, isOpen))}</ul>`;
}

function renderField(
  { name, type, note, text, words: choices, fields }: IApiField,
  isOpen: boolean,
): SafeHtml {
  const facts = note === '' ? type : `${type}, ${note}`;
  const oneOf =
    choices.length === 0
      ? ''
      : safeHtml`<p class="muted">${words.call.oneOf} ${renderApiText(choices.map((choice) => `\`${choice}\``).join(', '))}.</p>`;
  const inside =
    fields.length === 0
      ? ''
      : safeHtml`<details${isOpen ? ' open' : ''}><summary>${renderIcon('chevron')}${words.call.inside}</summary>${renderApiFields(fields)}</details>`;
  return safeHtml`<li><p><b class="api-code">${name}</b> <span class="muted">${facts}</span></p><p>${renderApiText(text)}</p>${oneOf}${inside}</li>
`;
}
