import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import { importPath, importSourceField } from '../constants/import-rules.constant.js';
import { setUpWords as words } from '../constants/set-up-words.constant.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { ISetUpScreenParts } from '../interfaces/i-set-up-screen-parts.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { ITypedForm } from '../interfaces/i-typed-form.js';
import { renderIcon } from './admin-icon.function.js';
import { renderSourceName } from './import-source-name.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { listTimeZones } from './time-zones.function.js';
import { toFieldState } from './typed-form.function.js';

const { done: doneWords } = words;

/** The most characters of the list of components: several hundred lines, and well under what a request may send. */
const componentListLength = 50_000;

/** Draws the set-up screen, and the one after it (F50, design part 1 §0.1; look guide §4 and §6). */
export class SetUpContentService {
  /** @param parts - what the screen works with. */
  constructor(private readonly parts: Pick<ISetUpScreenParts, 'forms' | 'publicUrl'>) {}

  /**
   * Draws the form.
   *
   * @param member - who fills it in.
   * @param pageId - the id the page is to get, so that a form that is sent twice makes one page.
   * @param typed - what was typed before, and what does not fit.
   * @returns everything under the heading.
   */
  renderForm(member: ISignedInMember, pageId: string, typed: ITypedForm): SafeHtml {
    const { forms, publicUrl } = this.parts;
    const name = forms.renderTextField({
      ...toFieldState(typed, 'name'),
      label: words.name,
      hint: words.nameHint,
      value: typed.values.get('name') ?? '',
      maxLength: componentTextLimits.name,
      isRequired: true,
    });
    const components = forms.renderTextArea({
      ...toFieldState(typed, 'components'),
      label: words.components,
      hint: words.componentsHint,
      value: typed.values.get('components') ?? '',
      maxLength: componentListLength,
      isRequired: true,
    });
    const consequence =
      publicUrl === null ? words.publishWillAnywhere : words.publishWill(toPlace(publicUrl));
    return safeHtml`<p class="lead">${words.lead}</p>
${Object.values(ImportSource).map(renderOffer)}<form class="set-up-form" method="post" action="/set-up" autocomplete="off">
${forms.renderToken(member)}${forms.renderHiddenFields(new Map([['pageId', pageId]]))}
${name}
${components}
${this.renderTimeZone(typed)}
<button class="button">${words.publish}</button><p class="hint">${consequence}</p>
</form>`;
  }

  /**
   * Draws where the page is, for the message after the set-up.
   *
   * @returns the sentence, with the address when `status.yml` says it.
   */
  renderWhereabouts(): SafeHtml | string {
    const { publicUrl } = this.parts;
    return publicUrl === null
      ? doneWords.publishedText
      : safeHtml`${doneWords.publishedAt} <a href="${publicUrl}">${toPlace(publicUrl)}</a>.`;
  }

  /**
   * Draws what is worth doing next.
   *
   * @returns the content.
   */
  renderNextSteps(): SafeHtml {
    const steps = [
      this.renderStep('/people', doneWords.colleague, doneWords.colleagueText),
      this.renderStep('/settings', doneWords.look, doneWords.lookText),
    ];
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${doneWords.next}</h2></div>
<ul class="rows">${steps}</ul></section>`;
  }

  /**
   * Draws the button to the page.
   *
   * @returns the button; `null` when `status.yml` does not say where the page is.
   */
  renderOpenButton(): SafeHtml | null {
    const { publicUrl } = this.parts;
    return publicUrl === null
      ? null
      : safeHtml`<a class="button" href="${publicUrl}">${doneWords.open}</a>`;
  }

  /** @returns the list of the time zones: open until one is chosen, which the script does at once. */
  private renderTimeZone(typed: ITypedForm): SafeHtml {
    const chosen = typed.values.get('timeZone') ?? '';
    const list = this.parts.forms.renderSelect({
      ...toFieldState(typed, 'timeZone'),
      label: words.timeZoneField,
      hint: words.timeZoneHint,
      options: [
        { value: '', label: words.timeZoneNone },
        ...listTimeZones('UTC').map((value) => ({ value, label: value.replaceAll('_', ' ') })),
      ],
      chosen: [chosen],
      isRequired: true,
    });
    const isOpen = chosen === '' || typed.errors.has('timeZone');
    return safeHtml`<details data-time-zone${isOpen ? ' open' : ''}><summary>${renderIcon('chevron')}<span>${words.timeZone}<span data-chosen></span></span></summary>
${list}</details>`;
  }

  private renderStep(path: string, title: string, text: string): SafeHtml {
    return safeHtml`<li><div><a class="row-title" href="${path}">${title}</a><p>${text}</p></div>${renderIcon('chevron')}</li>
`;
  }
}

/** @returns the offer to import a page from a service, which leads straight to the form for its key. */
function renderOffer(source: ImportSource): SafeHtml {
  const { lead, link } = words.imports[source];
  const address = `${importPath}?${importSourceField}=${source}`;
  return safeHtml`<p class="lead">${lead} <a href="${address}">${renderSourceName(source, link)}</a></p>
`;
}

/** @returns an address the way people say it. */
function toPlace(address: string): string {
  return address.replace(/^https?:\/\//, '').replace(/\/$/, '');
}
