import { pageWords } from '../constants/page-words.constant.js';
import { signUpFormParts } from '../constants/sign-up-form-parts.constant.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { labelComponents } from './component-labels.function.js';
import { renderPageIcon } from './page-icon.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { listVisibleComponents } from './visible-components.function.js';

const words = pageWords.signUp;
const parts = signUpFormParts;

/** What the script can say of a sign-up that did not arrive, by the outcome it finds; `SignUpFailure` of the script. */
const failures = [
  ['refused', words.refusedTitle, words.refused],
  ['tooMany', words.tooManyTitle, words.tooMany],
  ['unreachable', words.unreachableTitle, words.unreachable],
] as const;

/**
 * Draws the form by which a reader signs up for emails (F50, design part 2 §10.1, look guide §6).
 *
 * @remarks
 * It posts to the subscriber port, on a host of its own. Without a script the browser goes there, and the server sends it back
 * to the message `#check-mail`. With one the page stays, and it can also say that the server does not answer. The page is
 * public, so nothing in it says who signed up.
 */
export class SignUpFormService {
  /**
   * @param model - the public model.
   * @returns the form, for the body of the panel "Get updates"; `null` while there is no sign-up.
   */
  renderForm(model: ISiteModel): SafeHtml | null {
    const { subscriberUrl } = model.page;
    if (subscriberUrl === undefined) return null;
    return safeHtml`<form class="panel-body subscribe" method="post" action="${new URL(parts.path, subscriberUrl).href}" data-status-sign-up data-status-key="sign-up">
<p class="subscribe-sent small" id="${parts.sentAnchor}" tabindex="-1"><b>${words.sentTitle}</b> ${words.sent}</p>
${failures.map(renderFailure)}<div><label class="label" for="email">${words.address}</label>
<div class="subscribe-row"><input class="input" id="email" type="email" name="${parts.addressField}" autocomplete="email" maxlength="254" required><button class="button">${words.subscribe}</button></div></div>
<fieldset><legend class="hidden-text">${words.scope}</legend>
<label class="choice"><input type="radio" name="${parts.scopeField}" value="${parts.wholePage}" checked>${words.wholePage}</label>
${renderComponentChoices(model)}</fieldset>
<p class="small muted">${words.promise}</p>
<p class="subscribe-without-script small muted">${words.withoutScript}</p>
</form>
`;
  }
}

/** @returns a message that only the script shows. */
function renderFailure([outcome, title, text]: (typeof failures)[number]): SafeHtml {
  return safeHtml`<p class="subscribe-failed small" role="alert" data-status-sign-up-failure="${outcome}" hidden>${renderPageIcon('degraded')}<span><b>${title}</b> ${text}</span></p>
`;
}

/** @returns the choice of components, which the style shows once it is made; nothing on a page without any. */
function renderComponentChoices({ components, groups }: ISiteModel): SafeHtml | string {
  const visible = listVisibleComponents(components);
  if (visible.length === 0) return '';
  const labels = labelComponents(visible, groups);
  const choices = visible.map(
    ({ id }) =>
      safeHtml`<label class="choice" data-status-key="sign-up:${id}"><input type="checkbox" name="${parts.componentField}" value="${id}">${labels.get(id) ?? ''}</label>
`,
  );
  return safeHtml`<label class="choice"><input type="radio" name="${parts.scopeField}" value="${parts.someComponents}" id="only-parts">${words.someComponents}</label>
<div class="subscribe-parts" data-status-key="sign-up-components">
${choices}</div>`;
}
