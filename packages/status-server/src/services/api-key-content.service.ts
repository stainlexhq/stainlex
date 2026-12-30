import { apiKeyRules } from '../constants/api-key-rules.constant.js';
import { peopleTextLimits } from '../constants/people-text-limits.constant.js';
import { peopleWords, scopeLabels } from '../constants/people-words.constant.js';
import { ApiKeyScope } from '../enums/api-key-scope.enum.js';
import type { IApiKey } from '../interfaces/i-api-key.js';
import type { IChoiceField } from '../interfaces/i-form-field.js';
import type { IPeopleView } from '../interfaces/i-people-view.js';
import type { ITypedForm } from '../interfaces/i-typed-form.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import { isKeyAlive } from './api-key.service.js';
import type { ChangeFormService } from './change-form.service.js';
import { renderConfirm } from './confirm-form.function.js';
import { formatDay } from './format-day.function.js';
import { isScopeBeyondRole } from './route-permission.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { toFieldState } from './typed-form.function.js';

const { key: words } = peopleWords;

/** Draws the API keys on the screen "People and keys" (F50, design part 3 §12 and appendix §D, screen 7). */
export class ApiKeyContentService {
  /**
   * @param forms - draws the forms and their fields.
   * @param changeForms - makes what every change carries.
   */
  constructor(
    private readonly forms: AdminFormService,
    private readonly changeForms: ChangeFormService,
  ) {}

  /**
   * Draws the list: the keys that work, and folded away the ones that are over.
   *
   * @param view - what the screen shows.
   * @returns the panel.
   */
  renderList(view: IPeopleView): SafeHtml {
    const alive = view.keys.filter((key) => isKeyAlive(key, view.nowMs));
    const over = view.keys.filter((key) => !isKeyAlive(key, view.nowMs));
    const rows =
      alive.length === 0
        ? safeHtml`<li><p>${words.none}</p></li>`
        : safeHtml`${alive.map((key) => this.renderKey(view, key))}`;
    const overKeys =
      over.length === 0
        ? ''
        : safeHtml`<details class="panel-footer keys-over"><summary>${renderIcon('chevron')}${words.endedKeys} (${over.length})</summary>
<ul>${over.map((key) => this.renderOver(view, key))}</ul></details>`;
    const link = view.member.hasRecentSignIn
      ? safeHtml`<a class="panel-link" href="/people?add=key#keyName">${words.makeLink}</a>`
      : '';
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.title}</h2>${link}</div>
<ul class="rows">${rows}</ul>
${overKeys}</section>`;
  }

  /**
   * Draws the form that makes a key.
   *
   * @param view - what the screen shows.
   * @param typed - what was typed before, and what does not fit.
   * @param isWanted - whether the person asked for it; else it is folded away.
   * @returns the form.
   */
  renderMakeForm({ page, member }: IPeopleView, typed: ITypedForm, isWanted: boolean): SafeHtml {
    const lifetimes: IChoiceField = {
      ...toFieldState(typed, 'lifetimeDays'),
      label: words.lifetime,
      options: apiKeyRules.lifetimesInDays.map((days) => ({
        value: String(days),
        label: words.lifetimes[days],
      })),
      chosen: [typed.values.get('lifetimeDays') ?? String(apiKeyRules.usualLifetimeInDays)],
    };
    return this.forms.renderFoldedForm(
      words.make,
      {
        path: '/people',
        member,
        hiddenFields: this.changeForms.createFields(page, { action: 'makeKey' }),
        sections: [
          safeHtml`${this.forms.renderTextField({
            ...toFieldState(typed, 'keyName'),
            label: words.name,
            hint: words.nameHint,
            value: typed.values.get('keyName') ?? '',
            maxLength: peopleTextLimits.name,
            isRequired: true,
          })}${this.forms.renderSegments({
            ...toFieldState(typed, 'scope'),
            label: words.scope,
            hint: words.scopeHint,
            options: Object.values(ApiKeyScope).map((scope) => ({
              value: scope,
              label: scopeLabels[scope],
            })),
            chosen: [typed.values.get('scope') ?? ApiKeyScope.read],
          })}${this.forms.renderSelect(lifetimes)}`,
        ],
        consequence: words.makeConsequence,
        buttonLabel: words.makeButton,
        isSecondary: true,
      },
      isWanted || typed.values.has('keyName'),
    );
  }

  /**
   * Draws a key that was just made. It is on this one answer and nowhere else.
   *
   * @param name - what it is for.
   * @param secret - the key.
   * @returns the panel.
   */
  renderNewKey(name: string, secret: string): SafeHtml {
    // A field, so that the keyboard alone can choose all of it. The first line break is not part of its text.
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title"><label for="newKey">${name}</label></h2></div>
<div class="panel-body"><textarea class="input figure new-key" id="newKey" rows="2" readonly spellcheck="false" aria-describedby="newKey-hint">
${secret}</textarea><p class="hint" id="newKey-hint">${words.keyHint}</p></div></section>`;
  }

  /** @returns the row of a key that works, with the question that ends it. */
  private renderKey({ page, member, zone }: IPeopleView, key: IApiKey): SafeHtml {
    const day = (atMs: number): string => formatDay(atMs, zone.zoneId);
    const lastUse = key.lastUsedAt === null ? 'Not used yet' : `Last used ${day(key.lastUsedAt)}`;
    const end = member.hasRecentSignIn
      ? renderConfirm(this.forms, {
          path: '/people',
          member,
          hiddenFields: this.changeForms.createFields(page, { action: 'endKey', keyId: key.id }),
          summary: words.end,
          question: `End the key for ${key.name}?`,
          text: words.endText,
          buttonLabel: words.endButton,
          isOpen: false,
        })
      : '';
    return safeHtml`<li class="key-row" id="key-${key.id}"><div><span class="row-title">${key.name}</span><p>${scopeLabels[key.scope]}. Ends ${day(key.expiresAt)}. ${lastUse}.</p><p>${this.describeMaking(key, day(key.createdAt))}</p>${this.renderLimit(key)}${end}</div></li>
`;
  }

  /** @returns the line of a key that is over. */
  private renderOver({ zone }: IPeopleView, key: IApiKey): SafeHtml {
    const { revokedAt, expiresAt } = key;
    const endedAtMs = revokedAt ?? expiresAt;
    const end = revokedAt === null ? 'Its time was over' : 'Ended by an owner';
    return safeHtml`<li><b>${key.name}</b> ${end} on ${formatDay(endedAtMs, zone.zoneId)}.</li>
`;
  }

  /** @returns what a key does less than it was made for, since who made it has a lower role now. */
  private renderLimit({ scope, makerRole }: IApiKey): SafeHtml | string {
    return makerRole !== null && isScopeBeyondRole(scope, makerRole)
      ? safeHtml`<p>${words.limited[makerRole]}</p>`
      : '';
  }

  /** @returns who made a key, and when. */
  private describeMaking({ makerName }: IApiKey, day: string): string {
    return makerName === null ? `Made ${day}.` : `Made by ${makerName}, ${day}.`;
  }
}
