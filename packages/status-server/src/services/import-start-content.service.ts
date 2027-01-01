import {
  importAgainPath,
  importKeyField,
  importPath,
  importServicePath,
  importSourceField,
} from '../constants/import-rules.constant.js';
import { importScreenWords } from '../constants/import-screen-words.constant.js';
import { importSourceWords } from '../constants/import-source-words.constant.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IAccountPage } from '../interfaces/i-import-run.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import { renderSourceName } from './import-source-name.function.js';
import { renderPanel } from './incident-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { choice, service: serviceWords, start: words } = importScreenWords;

/** Draws where an import begins: which service it is, the key, and which page when the account has several (F50, appendix §D, screen 11). */
export class ImportStartContentService {
  /** @param forms - draws the forms. */
  constructor(private readonly forms: AdminFormService) {}

  /**
   * Draws the services to choose from, each as the way to its form.
   *
   * @returns the content.
   */
  renderServices(): SafeHtml {
    const rows = Object.values(ImportSource).map((source) => {
      const { name, need } = importSourceWords[source].service;
      const address = `${importAgainPath}&${importSourceField}=${source}`;
      return safeHtml`<li><div><a class="row-title" href="${address}">${renderSourceName(source, name)}</a><p>${need}</p></div>${renderIcon('chevron')}</li>
`;
    });
    return renderPanel(serviceWords.label, safeHtml`<ul class="rows import-services">${rows}</ul>`);
  }

  /**
   * Draws the form for the key. It asks for nothing else, since the key says which pages there are.
   *
   * @param source - the service the key is of.
   * @param member - who looks: an owner.
   * @param error - what is wrong with the key that was sent. The key itself does not come back.
   * @returns the content.
   */
  renderStart(source: ImportSource, member: ISignedInMember, error?: string): SafeHtml {
    const { facts, help, helpUrl, key: keyLabel, keySteps } = importSourceWords[source].start;
    const key = this.forms.renderSecretField({
      ...{ name: importKeyField, label: keyLabel, hint: words.keyHint },
      ...(error === undefined ? {} : { error }),
    });
    const form = this.forms.renderForm({
      ...{ path: importPath, member, title: words.form, sections: [key] },
      hiddenFields: new Map([['action', 'read'], ...toSourceFields(source)]),
      ...{ consequence: words.consequence, buttonLabel: words.button },
    });
    const where = safeHtml`<div class="panel-body small">${renderNotes(keySteps)}<p><a class="panel-link" href="${helpUrl}" rel="noreferrer">${help}</a></p></div>`;
    return safeHtml`<div class="columns"><div class="stack">${form}</div>
<div class="stack">${renderPanel(words.where, where)}${renderFacts(facts)}
<p class="small"><a class="panel-link" href="${importServicePath}">${words.otherService}</a></p></div></div>`;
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

/** @returns short sentences as a list. */
function renderNotes(notes: readonly string[]): SafeHtml {
  return safeHtml`<ul class="import-notes">${notes.map((note) => safeHtml`<li>${note}</li>`)}</ul>`;
}

/** @returns what to know before anything is read; nothing without any. */
function renderFacts(facts: readonly string[]): SafeHtml | string {
  if (facts.length === 0) return '';
  const notes = safeHtml`<div class="panel-body small">${renderNotes(facts)}</div>`;
  return safeHtml`
${renderPanel(words.facts, notes)}`;
}

/** @returns what the form says of its service: nothing for Statuspage, as the forms that were open before task 1910. */
function toSourceFields(source: ImportSource): ReadonlyArray<readonly [string, string]> {
  return source === ImportSource.statuspage ? [] : [[importSourceField, source]];
}
