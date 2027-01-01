import { importKeyField, importPath } from '../constants/import-rules.constant.js';
import { importScreenWords } from '../constants/import-screen-words.constant.js';
import type { IAccountPage } from '../interfaces/i-import-run.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderPanel } from './incident-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { choice, start: words } = importScreenWords;

/** Draws where an import begins: the key, and which page when the account has several (F50, appendix §D, screen 11). */
export class ImportStartContentService {
  /** @param forms - draws the forms. */
  constructor(private readonly forms: AdminFormService) {}

  /**
   * Draws the form for the key. It asks for nothing else, since the key says which pages there are.
   *
   * @param member - who looks: an owner.
   * @param error - what is wrong with the key that was sent. The key itself does not come back.
   * @returns the content.
   */
  renderStart(member: ISignedInMember, error?: string): SafeHtml {
    const key = this.forms.renderSecretField({
      ...{ name: importKeyField, label: words.key, hint: words.keyHint },
      ...(error === undefined ? {} : { error }),
    });
    const form = this.forms.renderForm({
      ...{ path: importPath, member, title: words.form, sections: [key] },
      hiddenFields: new Map([['action', 'read']]),
      ...{ consequence: words.consequence, buttonLabel: words.button },
    });
    const steps = words.whereSteps.map((step) => safeHtml`<li>${step}</li>`);
    const where = safeHtml`<div class="panel-body small"><ul class="import-notes">${steps}</ul><p><a class="panel-link" href="${words.helpUrl}" rel="noreferrer">${words.help}</a></p></div>`;
    return safeHtml`<div class="columns"><div class="stack">${form}</div>
<div class="stack">${renderPanel(words.where, where)}</div></div>`;
  }

  /**
   * Draws the pages of the account, to choose one.
   *
   * @param pages - the pages.
   * @param member - who looks.
   * @param error - what is wrong with what was sent.
   * @returns the content.
   */
  renderChoice(pages: readonly IAccountPage[], member: ISignedInMember, error?: string): SafeHtml {
    const options = pages.map(({ id, name, url }) => ({
      value: id,
      label: url === null ? name : `${name}, ${new URL(url).hostname}`,
    }));
    const list = this.forms.renderSelect({
      ...{ name: 'page', label: choice.label, chosen: [], isRequired: true },
      options: [{ value: '', label: choice.none }, ...options],
      ...(error === undefined ? {} : { error }),
    });
    const form = this.forms.renderForm({
      ...{ path: importPath, member, sections: [list] },
      hiddenFields: new Map([['action', 'choose']]),
      ...{ consequence: choice.consequence, buttonLabel: choice.button },
    });
    const token = this.forms.renderToken(member);
    const other = safeHtml`<form method="post" action="${importPath}">${token}${this.forms.renderHiddenFields(new Map([['action', 'otherKey']]))}<button class="button button-secondary">${choice.otherKey}</button></form>`;
    return safeHtml`<div class="stack import-live">${form}${other}</div>`;
  }
}
