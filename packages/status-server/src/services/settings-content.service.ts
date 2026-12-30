import type { PageFields } from '@stainlex/status';

import { customTextFields } from '../constants/custom-text-fields.constant.js';
import { settingsWords } from '../constants/settings-words.constant.js';
import type { IAdminForm } from '../interfaces/i-admin-form.js';
import type { IChangeSetback } from '../interfaces/i-change-setback.js';
import type {
  ISettingsReading,
  ISettingsScreenTools,
  ISettingsView,
} from '../interfaces/i-settings-screen.js';
import { renderMessage } from './admin-message.function.js';
import { renderIcon } from './admin-icon.function.js';
import { renderFact } from './component-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import type { SettingsFormService } from './settings-form.service.js';
import type { SettingsPreviewService } from './settings-preview.service.js';
import { renderSignInAgain } from './sign-in-again.function.js';

const { custom: customWords, fields: labels } = settingsWords;

/** The address of the screen. */
export const settingsPath = '/settings';

/** The name of the button that shows the preview and saves nothing. */
export const previewButtonName = 'showPreview';

/** Draws what is under the heading of the screen "Look and settings" (F50, design appendix §D, screen 8). */
export class SettingsContentService {
  /**
   * @param tools - what the screen works with.
   * @param fieldForms - draws the fields.
   * @param previews - draws the preview.
   */
  constructor(
    private readonly tools: ISettingsScreenTools,
    private readonly fieldForms: SettingsFormService,
    private readonly previews: SettingsPreviewService,
  ) {}

  /**
   * Draws the form beside the preview.
   *
   * @param view - what is saved. Its revision is what the person has seen.
   * @param reading - what the form shows, when that is something else.
   * @returns the content. While something is wrong with the form, the preview shows what is saved.
   */
  async renderForms(
    view: ISettingsView,
    reading: ISettingsReading = { fields: view.fields, errors: new Map() },
  ): Promise<SafeHtml> {
    const isSaved = reading.fields === view.fields || reading.errors.size > 0;
    const form = this.renderForm(view, reading, { buttonLabel: settingsWords.save });
    return safeHtml`<div class="columns columns-even">
${form}
${await this.previews.renderPanel(isSaved ? view.fields : reading.fields, isSaved)}
</div>`;
  }

  /**
   * Draws both versions: the person's own, ready to be sent again, beside what is on the page.
   *
   * @param view - what is saved now.
   * @param fields - what the person sent.
   * @param setback - why it was not saved. A field that only the other one changed gets the new value.
   * @returns the content.
   */
  async renderBothVersions(
    view: ISettingsView,
    fields: PageFields,
    { title, text, untouchedFields }: IChangeSetback,
  ): Promise<SafeHtml> {
    const present = Object.entries(view.fields).filter(([name]) => untouchedFields.has(name));
    const merged: PageFields = { ...fields, ...Object.fromEntries(present) };
    const form = this.renderForm(
      view,
      { fields: merged, errors: new Map() },
      { title: settingsWords.yours, buttonLabel: settingsWords.saveAnyway },
      safeHtml`<a class="button button-quiet" href="${settingsPath}">${settingsWords.leaveMineOut}</a>`,
    );
    return safeHtml`${renderMessage({ tone: 'ask', title, text })}<div class="columns columns-even">
${form}
<div class="stack">${this.renderFacts(view)}${await this.previews.renderPanel(merged, false)}</div>
</div>`;
  }

  /**
   * Draws the settings for somebody who has to sign in again before they can change them.
   *
   * @param view - what is saved.
   * @returns the content.
   */
  async renderReadOnly(view: ISettingsView): Promise<SafeHtml> {
    return safeHtml`${renderSignInAgain(settingsPath)}<div class="columns columns-even">
${this.renderFacts(view)}
${await this.previews.renderPanel(view.fields, true)}
</div>`;
  }

  private renderForm(
    { page, member }: ISettingsView,
    reading: ISettingsReading,
    words: Pick<IAdminForm, 'title' | 'buttonLabel'>,
    wayOut: SafeHtml | string = '',
  ): SafeHtml {
    const { changeForms, forms } = this.tools;
    // The first button of a form is also what the Enter key presses, and a preview does no harm.
    const preview = safeHtml`<button class="button button-secondary" name="${previewButtonName}" value="yes" formaction="${settingsPath}#preview">${settingsWords.showPreview}</button>`;
    return forms.renderForm({
      ...words,
      path: settingsPath,
      member,
      hasFiles: true,
      hiddenFields: changeForms.createFields(page, this.fieldForms.listImageKeys(reading.fields)),
      sections: this.fieldForms.renderSections(reading),
      consequence: settingsWords.saveWill,
      wayOut: safeHtml`${wayOut}${preview}`,
    });
  }

  /** @returns what is saved, in words. The images are in the preview beside it. */
  private renderFacts({ fields }: ISettingsView): SafeHtml {
    const { nothing } = settingsWords;
    const links =
      fields.links.length === 0
        ? nothing
        : safeHtml`<ul class="stack-small">${fields.links.map(
            ({ label, url }) => safeHtml`<li>${label}: ${url}</li>`,
          )}</ul>`;
    const facts = [
      renderFact(labels.name, fields.name),
      renderFact(labels.headline, fields.headline ?? nothing),
      renderFact(labels.description, fields.description ?? nothing),
      renderFact(labels.theme, labels.themes[fields.theme]),
      renderFact(labels.accentColour, fields.accentColour ?? labels.usualAccent),
      renderFact(labels.links, links),
      renderFact(
        labels.poweredBy,
        fields.isPoweredByHidden ? labels.poweredByHidden : labels.poweredByShown,
      ),
      renderFact(labels.timeZone, fields.timeZone.replaceAll('_', ' ')),
      renderFact(
        labels.search,
        fields.isHiddenFromSearch ? labels.searchAway : labels.searchWelcome,
      ),
      ...customTextFields.map(({ label, name }) =>
        renderFact(label, renderCustomText(fields[name])),
      ),
    ];
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${settingsWords.onPageNow}</h2></div>
<dl class="details settings-facts">${facts}</dl></section>`;
  }
}

/** @returns a text of the team's own, folded away; as text, since nothing of it is ever drawn in the admin. */
function renderCustomText(text: string | null): SafeHtml | string {
  return text === null
    ? settingsWords.nothing
    : safeHtml`<details><summary>${renderIcon('chevron')}${customWords.showText}</summary><pre class="code-text" tabindex="0">${text}</pre></details>`;
}
