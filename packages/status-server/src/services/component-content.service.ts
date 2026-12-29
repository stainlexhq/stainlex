import type { IComponent, IIncidentClaim } from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import type { IChangeSetback } from '../interfaces/i-change-setback.js';
import type { IComponentDetails } from '../interfaces/i-component-details.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import { renderMessage } from './admin-message.function.js';
import type { ComponentCheckFormService } from './component-check-form.service.js';
import type { ComponentDetailsFormService } from './component-details-form.service.js';
import {
  renderClaimLinks,
  renderComponentFacts,
  renderComponentPreview,
  toComponentPath,
} from './component-facts.function.js';
import type { ComponentStatusFormService } from './component-status-form.service.js';
import { renderConfirm } from './confirm-form.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { component: words } = componentWords;

const noErrors: ReadonlyMap<string, string> = new Map();

/** @returns what open incidents and running downtime claim for one component. */
export function listOwnClaims(
  { claims }: IComponentScreenView,
  { id }: IComponent,
): readonly IIncidentClaim[] {
  return claims.filter(({ componentId }) => componentId === id);
}

/** Draws what is under the heading of a component's own screen (F50, design appendix §D, screen 6). */
export class ComponentContentService {
  /**
   * @param tools - what the screens of the components work with.
   * @param statusForms - draws the form with the status.
   * @param detailsForms - draws the fields of the other one.
   * @param checkForms - draws the checks that watch it.
   */
  constructor(
    private readonly tools: IComponentScreenTools,
    private readonly statusForms: ComponentStatusFormService,
    private readonly detailsForms: ComponentDetailsFormService,
    private readonly checkForms: ComponentCheckFormService,
  ) {}

  /**
   * Draws a component for somebody who may only look.
   *
   * @param view - the components as they are.
   * @param component - the component.
   * @returns the content.
   */
  async renderFacts(view: IComponentScreenView, component: IComponent): Promise<SafeHtml> {
    return safeHtml`<div class="columns">
<div class="stack">
${renderComponentFacts(view, component, words.details)}
${await this.checkForms.renderPanel(view, component)}
</div>
${renderComponentPreview(component)}
</div>`;
  }

  /**
   * Draws the forms: the status first, because it is what most people come for, then the details, the checks, and the way
   * off the page.
   *
   * @param view - the components as they are.
   * @param component - the component.
   * @param details - the values of the details.
   * @param errors - what is wrong with them, by the name of the field.
   * @returns the content.
   */
  async renderForms(
    view: IComponentScreenView,
    component: IComponent,
    details: IComponentDetails = this.detailsForms.toDetails(component),
    errors: ReadonlyMap<string, string> = noErrors,
  ): Promise<SafeHtml> {
    const detailsForm = this.tools.forms.renderForm({
      title: words.details,
      path: toComponentPath(component),
      member: view.member,
      hiddenFields: this.createSaveFields(view),
      sections: this.detailsForms.renderSections(view, details, errors),
      consequence: words.saveWill,
      buttonLabel: words.save,
      isSecondary: true,
    });
    return safeHtml`<div class="columns">
<div class="stack">
${this.statusForms.renderForm(view, component)}
${detailsForm}
${await this.checkForms.renderPanel(view, component)}
</div>
${renderComponentPreview(component)}
</div>
${this.renderArchive(view, component, false)}`;
  }

  /**
   * Draws the question about archiving by itself, when the person has to read it again.
   *
   * @param view - the components as they are.
   * @param component - the component.
   * @returns the content.
   */
  renderArchiveQuestion(view: IComponentScreenView, component: IComponent): SafeHtml {
    return safeHtml`${renderComponentFacts(view, component, componentWords.onPageNow)}
${this.renderArchive(view, component, true)}`;
  }

  /**
   * Draws both versions of the details: the person's own, ready to be sent again, beside what is on the page.
   *
   * @param view - the components as they are.
   * @param component - the component.
   * @param details - what the person sent.
   * @param setback - why it was not saved. A field that only the other one changed gets the new value.
   * @returns the content.
   */
  renderBothVersions(
    view: IComponentScreenView,
    component: IComponent,
    details: IComponentDetails,
    { title, text, untouchedFields }: IChangeSetback,
  ): SafeHtml {
    const present = Object.entries(this.detailsForms.toDetails(component));
    const taken = Object.fromEntries(present.filter(([name]) => untouchedFields.has(name)));
    const path = toComponentPath(component);
    const form = this.tools.forms.renderForm({
      title: componentWords.yours,
      path,
      member: view.member,
      hiddenFields: this.createSaveFields(view),
      sections: this.detailsForms.renderSections(view, { ...details, ...taken }, noErrors),
      consequence: words.saveWill,
      buttonLabel: words.saveAnyway,
      wayOut: safeHtml`<a class="button button-quiet" href="${path}">${componentWords.leaveMineOut}</a>`,
    });
    return safeHtml`${renderMessage({ tone: 'ask', title, text })}<div class="columns columns-even">
${form}
${renderComponentFacts(view, component, componentWords.onPageNow)}
</div>`;
  }

  /** @returns the question about archiving, which names what is open about the component. */
  private renderArchive(
    view: IComponentScreenView,
    component: IComponent,
    isOpen: boolean,
  ): SafeHtml {
    const claims = listOwnClaims(view, component);
    const named =
      claims.length === 0
        ? ''
        : safeHtml` ${words.archiveNamed} ${renderClaimLinks(claims)}. ${words.archiveNamedText}`;
    return renderConfirm(this.tools.forms, {
      path: toComponentPath(component),
      member: view.member,
      hiddenFields: this.tools.changeForms.createFields(view.page, {
        action: 'archive',
        namedBy: claims.map(({ incidentId }) => incidentId).join(' '),
      }),
      summary: words.archive,
      question: words.archiveQuestion(component.name),
      text: safeHtml`${words.archiveText}${named}`,
      buttonLabel: words.archiveIt,
      isOpen,
    });
  }

  private createSaveFields({ page }: IComponentScreenView): ReadonlyMap<string, string> {
    return this.tools.changeForms.createFields(page, { action: 'save' });
  }
}
