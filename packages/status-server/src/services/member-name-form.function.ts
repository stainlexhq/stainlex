import { peopleTextLimits } from '../constants/people-text-limits.constant.js';
import { peopleWords } from '../constants/people-words.constant.js';
import type { IMemberNameForm } from '../interfaces/i-member-name-form.js';
import type { IOwnAccountScreenParts } from '../interfaces/i-own-account-screen-parts.js';
import type { IPeopleView } from '../interfaces/i-people-view.js';
import { renderIcon } from './admin-icon.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { toFieldState } from './typed-form.function.js';

const { person: words } = peopleWords;

/**
 * Draws the form that changes what a person is called, folded away under their account.
 *
 * @param tools - draw the fields.
 * @param view - the page, and who sends the form.
 * @param form - whose name it is, and what was typed before.
 * @returns the form.
 */
export function renderNameForm(
  { forms, changeForms }: Pick<IOwnAccountScreenParts, 'forms' | 'changeForms'>,
  { page, member }: Pick<IPeopleView, 'page' | 'member'>,
  { person: { id, name }, typed, path }: IMemberNameForm,
): SafeHtml {
  const fields = changeForms.createFields(page, { action: 'rename', memberId: id });
  const field = {
    ...toFieldState(typed, 'name'),
    label: words.name,
    value: typed.values.get('name') ?? name,
    maxLength: peopleTextLimits.name,
    isRequired: true,
    ...(id === member.id ? { purpose: 'name' as const } : {}),
  };
  return safeHtml`<details class="panel-footer"${typed.errors.has('name') ? ' open' : ''}><summary>${renderIcon('chevron')}${words.rename}</summary>
<form class="name-form" method="post" action="${path}" autocomplete="off">${forms.renderToken(member)}${forms.renderHiddenFields(fields)}${forms.renderTextField(field)}<button class="button button-secondary">${words.renameButton}</button></form></details>`;
}
