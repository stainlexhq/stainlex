import { peopleTextLimits } from '../constants/people-text-limits.constant.js';
import { peopleWords, roleRights } from '../constants/people-words.constant.js';
import { roleLabels } from '../constants/role-labels.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import type { IListedMember } from '../interfaces/i-listed-member.js';
import type { IPeopleView } from '../interfaces/i-people-view.js';
import type { ISignInProvider } from '../interfaces/i-sign-in-provider.js';
import type { ITypedForm } from '../interfaces/i-typed-form.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import type { ChangeFormService } from './change-form.service.js';
import { nameIssuer } from './find-provider.function.js';
import { formatDay } from './format-day.function.js';
import { listLiveKeys } from './api-key.service.js';
import { isOnlyOwner } from './only-owner.function.js';
import { toPersonPath } from './person-path.function.js';
import { renderNameForm } from './member-name-form.function.js';
import { describeZoneInSentence } from './person-zone.function.js';
import { isScopeBeyondRole } from './route-permission.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { toFieldState } from './typed-form.function.js';

const { person: words } = peopleWords;

/** The roles, the least first, as a form offers them. */
const roleOptions = Object.values(MemberRole).map((role) => ({
  value: role,
  label: roleLabels[role],
}));

/** What each role may do, under the choice. */
const roleHint = Object.values(MemberRole)
  .map((role) => `${roleLabels[role]}: ${roleRights[role]}`)
  .join(' ');

/** Draws the people on the screen "People and keys", and the screen of one of them (F50, design appendix §D, screen 7). */
export class PeopleContentService {
  /**
   * @param forms - draws the forms and their fields.
   * @param changeForms - makes what every change carries.
   * @param providers - the sign-in providers that are on.
   * @param adminUrl - where an added person signs in.
   */
  constructor(
    private readonly forms: AdminFormService,
    private readonly changeForms: ChangeFormService,
    private readonly providers: readonly ISignInProvider[],
    private readonly adminUrl: string,
  ) {}

  /**
   * Draws the list of the people.
   *
   * @param view - what the screen shows.
   * @returns the panel.
   */
  renderList(view: IPeopleView): SafeHtml {
    const link = view.member.hasRecentSignIn
      ? safeHtml`<a class="panel-link" href="#name">${words.addLink}</a>`
      : '';
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${peopleWords.people}</h2>${link}</div>
<ul class="rows">${view.members.map((person) => this.renderRow(view, person))}</ul>
${this.renderZone(view)}</section>`;
  }

  /**
   * Draws the form that adds a person.
   *
   * @param view - what the screen shows.
   * @param typed - what was typed before, and what does not fit.
   * @returns the form.
   */
  renderAddForm({ page, member }: IPeopleView, typed: ITypedForm): SafeHtml {
    const isMicrosoftOn = this.providers.some(({ method }) => method.name === 'microsoft');
    return this.forms.renderForm({
      path: '/people',
      member,
      title: words.add,
      hiddenFields: this.changeForms.createFields(page, { action: 'add' }),
      sections: [
        safeHtml`${this.forms.renderTextField({
          ...toFieldState(typed, 'name'),
          label: words.name,
          value: typed.values.get('name') ?? '',
          maxLength: peopleTextLimits.name,
          isRequired: true,
        })}${this.forms.renderTextField({
          ...toFieldState(typed, 'email'),
          label: words.email,
          hint: isMicrosoftOn ? words.emailHintMicrosoft : words.emailHint,
          value: typed.values.get('email') ?? '',
          maxLength: peopleTextLimits.email,
          isRequired: true,
        })}${this.renderRoles(typed, MemberRole.viewer)}`,
      ],
      consequence: `${words.addConsequence} ${new URL(this.adminUrl).host}.`,
      buttonLabel: words.addButton,
    });
  }

  /**
   * Draws the screen of one person.
   *
   * @param view - what the screen shows.
   * @param person - the person.
   * @param issuers - the issuers of their ways to sign in.
   * @param typed - what was chosen before, and what does not fit.
   * @returns everything under the heading.
   */
  renderPerson(
    view: IPeopleView,
    person: IListedMember,
    issuers: readonly string[],
    typed: ITypedForm,
  ): SafeHtml {
    if (!view.member.hasRecentSignIn) {
      return this.renderAccount(view, person, issuers);
    }
    const nameForm = renderNameForm({ forms: this.forms, changeForms: this.changeForms }, view, {
      person,
      typed,
      path: '/people',
    });
    const account = this.renderAccount(view, person, issuers, nameForm);
    const role = person.disabledAt === null ? this.renderRoleForm(view, person, typed) : '';
    return safeHtml`<div class="columns columns-even"><div class="stack">${role}${this.renderAccess(view, person)}</div>
<div class="stack">${account}</div></div>`;
  }

  /** @returns the mark and the word of somebody who cannot sign in. */
  renderSwitchedOff(): SafeHtml {
    return safeHtml`<span class="state state-unknown">${renderIcon('unknown')}${peopleWords.switchedOff}</span>`;
  }

  /** @returns a person's row, with a word beside the name of the one who looks at it. */
  private renderRow({ zone, member }: IPeopleView, person: IListedMember): SafeHtml {
    const { id, name, email, role, lastSignInAt, disabledAt } = person;
    const lastSignIn =
      lastSignInAt === null
        ? 'Has not signed in yet'
        : `Signed in ${formatDay(lastSignInAt, zone.zoneId)}`;
    const state =
      disabledAt === null
        ? safeHtml`<span class="muted">${roleLabels[role]}</span>`
        : this.renderSwitchedOff();
    const you = id === member.id ? ` ${peopleWords.you}` : '';
    return safeHtml`<li class="person-row"><div><a class="row-title" href="${toPersonPath(id)}">${name}</a>${you}<p>${email ?? words.noEmail}</p><p>${lastSignIn}</p></div>${state}</li>
`;
  }

  private renderRoles(typed: ITypedForm, usualRole: MemberRole): SafeHtml {
    return this.forms.renderSegments({
      ...toFieldState(typed, 'role'),
      label: words.role,
      hint: roleHint,
      options: roleOptions,
      chosen: [typed.values.get('role') ?? usualRole],
    });
  }

  private renderRoleForm(view: IPeopleView, person: IListedMember, typed: ITypedForm): SafeHtml {
    const { page, member, members } = view;
    if (isOnlyOwner(members, person.id)) {
      return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.role}</h2><span class="small muted">${roleLabels[person.role]}</span></div>
<p class="panel-body small muted">${words.onlyOwner}</p></section>`;
    }
    const action = { action: 'changeRole', memberId: person.id };
    return this.forms.renderForm({
      path: '/people',
      member,
      hiddenFields: this.changeForms.createFields(page, action),
      sections: [
        safeHtml`${this.renderRoles(typed, person.role)}${this.renderRoleKeyTick(view, person)}`,
      ],
      consequence: words.changeRoleConsequence,
      buttonLabel: words.changeRoleButton,
    });
  }

  /** @returns what can be done to a person's access, each with what it does and its button. */
  private renderAccess(view: IPeopleView, { id, disabledAt }: IListedMember): SafeHtml {
    const isSwitchOffOffered = id !== view.member.id;
    const acts =
      disabledAt === null
        ? [
            this.renderAct(view, id, ['endSessions', words.endSessions, words.endSessionsText]),
            ...(isSwitchOffOffered
              ? [this.renderAct(view, id, ['switchOff', words.switchOff, words.switchOffText])]
              : []),
          ]
        : [this.renderAct(view, id, ['letBackIn', words.letBackIn, words.letBackInText])];
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.access}</h2></div>
<ul class="rows">${acts}</ul></section>`;
  }

  /** @returns the tick that ends the API keys of a person with their access; nothing when they have made none. */
  private renderKeyTick(view: IPeopleView, memberId: string): SafeHtml | string {
    const count = listLiveKeys(view, memberId).length;
    if (count === 0) return '';
    const label = count === 1 ? words.endOneKey : words.endKeys(count);
    return this.forms.renderSwitch({ name: 'endKeys', label, isOn: true });
  }

  /** @returns the tick that ends the keys that reach further than a new role; nothing when no lower role would shorten one. */
  private renderRoleKeyTick(view: IPeopleView, { id, role }: IListedMember): SafeHtml | string {
    const isShortened =
      role !== MemberRole.viewer &&
      listLiveKeys(view, id).some(({ scope }) => isScopeBeyondRole(scope, MemberRole.viewer));
    return isShortened
      ? this.forms.renderSwitch({ name: 'endKeys', label: words.endKeysBeyondRole, isOn: true })
      : '';
  }

  private renderAct(
    view: IPeopleView,
    memberId: string,
    [action, label, text]: readonly [string, string, string],
  ): SafeHtml {
    const { page, member } = view;
    const fields = this.changeForms.createFields(page, { action, memberId });
    const buttonClass = action === 'switchOff' ? ' button-danger' : '';
    const tick = action === 'switchOff' ? this.renderKeyTick(view, memberId) : '';
    return safeHtml`<li><form class="act-row" method="post" action="/people"><div><p>${text}</p>${tick}</div>${this.forms.renderToken(member)}${this.forms.renderHiddenFields(fields)}<button class="button button-secondary button-small${buttonClass}">${label}</button></form></li>
`;
  }

  /** @returns how somebody comes in who has no way to sign in yet. */
  private explainNoMethod({ email, disabledAt }: IListedMember): string {
    if (disabledAt !== null) return words.noMethod;
    return email === null ? words.noMethodNoEmail : words.noMethodYet;
  }

  /** @returns whose days the screen shows, once on it. */
  private renderZone({ zone }: IPeopleView): SafeHtml {
    return safeHtml`<p class="panel-footer">${peopleWords.daysAreIn(describeZoneInSentence(zone))}</p>`;
  }

  private renderAccount(
    view: IPeopleView,
    person: IListedMember,
    issuers: readonly string[],
    nameForm: SafeHtml | string = '',
  ): SafeHtml {
    const { email, role, createdAt, lastSignInAt } = person;
    const day = (atMs: number): string => formatDay(atMs, view.zone.zoneId);
    const labels = issuers.map((issuer) => nameIssuer(this.providers, issuer));
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.account}</h2></div>
<dl class="details account-details"><div><dt>${words.email}</dt><dd>${email ?? words.noEmail}</dd></div>
<div><dt>${peopleWords.own.role}</dt><dd>${roleLabels[role]}</dd></div>
<div><dt>${words.signsInWith}</dt><dd>${labels.length === 0 ? this.explainNoMethod(person) : labels.join(', ')}</dd></div>
<div><dt>${words.lastSignIn}</dt><dd>${lastSignInAt === null ? words.never : day(lastSignInAt)}</dd></div>
<div><dt>${words.since}</dt><dd>${day(createdAt)}</dd></div></dl>
${nameForm}
${this.renderZone(view)}</section>`;
  }
}
