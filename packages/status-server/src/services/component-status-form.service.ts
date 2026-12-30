import { ComponentStatus, type IComponent, pageWords } from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IChangeSetback } from '../interfaces/i-change-setback.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { IFormOption } from '../interfaces/i-form-field.js';
import { renderMessage } from './admin-message.function.js';
import {
  listDecidingClaims,
  renderClaimLinks,
  renderComponentFacts,
  toComponentPath,
} from './component-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText } from './sent-form.function.js';

const { component: words, fields, list } = componentWords;

/** Names the component whose status is set: the button of its row, or a hidden field. */
const setStatusField = 'setStatus';

const options: readonly IFormOption[] = Object.values(ComponentStatus).map((status) => ({
  value: status,
  label: pageWords.statuses[status].label,
}));

/** @returns the name of the list with a component's status. */
function toStatusField(componentId: string): string {
  return `status-${componentId}`;
}

/**
 * Sets the status of a component by hand (F50, SP-14): in its row of the list, which is the shortest way, and on its own
 * screen. No incident is opened.
 */
export class ComponentStatusFormService {
  /** @param tools - what the screens of the components work with. */
  constructor(private readonly tools: IComponentScreenTools) {}

  /** @returns whether a sent form sets a status. */
  isStatusForm(form: FormData): boolean {
    return form.has(setStatusField);
  }

  /**
   * Draws the list and the button of a component's row. They stand in one form around all rows.
   *
   * @param component - the component.
   * @returns the two.
   */
  renderRowFields({ id, name, ownStatus }: IComponent): SafeHtml {
    const field = toStatusField(id);
    const chosen: string = ownStatus;
    const choices = options.map(
      ({ value, label }) =>
        safeHtml`<option value="${value}"${value === chosen ? ' selected' : ''}>${label}</option>`,
    );
    return safeHtml`<div class="row-fields"><label class="hidden-text" for="${field}">${list.statusOf(name)}</label><select class="input" id="${field}" name="${field}">${choices}</select><button class="button button-secondary button-quiet" name="${setStatusField}" value="${id}">${list.set}<span class="hidden-text">${list.setStatusOf(name)}</span></button></div>`;
  }

  /**
   * Draws the form on the component's own screen.
   *
   * @param view - the components as they are.
   * @param component - the component.
   * @returns the form.
   */
  renderForm({ page, member, claims }: IComponentScreenView, component: IComponent): SafeHtml {
    const deciding = listDecidingClaims({ claims }, component);
    const status = pageWords.statuses[component.shownStatus].inSentence;
    const reason =
      deciding.length === 0
        ? ''
        : safeHtml`<p class="hint">${words.claimed(status)} ${renderClaimLinks(deciding)}. ${words.claimedRule}</p>`;
    return this.tools.forms.renderForm({
      path: toComponentPath(component),
      member,
      hiddenFields: this.tools.changeForms.createFields(page, { [setStatusField]: component.id }),
      sections: [safeHtml`${this.renderSelect(component, component.ownStatus)}${reason}`],
      consequence: words.setStatusWill,
      buttonLabel: words.setStatus,
    });
  }

  /**
   * Sets the status a form asks for.
   *
   * @param form - the form as sent, of the list or of the component's screen.
   * @param view - the components as they are.
   * @param returnPath - the screen the form is on.
   * @returns the way back to it; or both versions, when somebody else changed the component in the meantime.
   */
  async setStatus(
    form: FormData,
    view: IComponentScreenView,
    returnPath: string,
  ): Promise<Response> {
    const { views, changeForms, content, pages, setbacks } = this.tools;
    const component = views.requireListed(view.components, readText(form, setStatusField));
    const { id } = component;
    const ownStatus = this.readStatus(form, id);
    const request = changeForms.readRequest(form, view.page, view.member, id);
    try {
      await content.components.change(request, id, { ownStatus });
    } catch (error) {
      const setback = await setbacks.describe(error, component.name, view.member);
      return this.askAgain(await views.readView(view.member), id, ownStatus, setback);
    }
    return pages.toRedirect(returnPath, { done: 'status', id });
  }

  /** @returns the status that was chosen for a component. */
  private readStatus(form: FormData, componentId: string): ComponentStatus {
    const text = readText(form, toStatusField(componentId));
    const status = Object.values(ComponentStatus).find((value: string) => value === text);
    if (status === undefined) {
      throw new RequestRefusedException(400);
    }
    return status;
  }

  private renderSelect({ id }: IComponent, chosen: ComponentStatus): SafeHtml {
    const name = toStatusField(id);
    return this.tools.forms.renderSelect({ name, label: fields.status, options, chosen: [chosen] });
  }

  /** @returns the screen with both versions, and the person's own ready to be sent again. */
  private askAgain(
    view: IComponentScreenView,
    componentId: string,
    ownStatus: ComponentStatus,
    { title, text }: IChangeSetback,
  ): Response {
    const { page, member, components } = view;
    const component = this.tools.views.requireListed(components, componentId);
    const path = toComponentPath(component);
    const form = this.tools.forms.renderForm({
      title: componentWords.yours,
      path,
      member,
      hiddenFields: this.tools.changeForms.createFields(page, { [setStatusField]: component.id }),
      sections: [this.renderSelect(component, ownStatus)],
      consequence: words.setStatusWill,
      buttonLabel: words.setAnyway,
      wayOut: safeHtml`<a class="button button-quiet" href="${path}">${componentWords.leaveMineOut}</a>`,
    });
    const screen = {
      title: component.name,
      back: { path: '/components', label: list.title },
      menuPath: '/components',
      member,
      actions: null,
      content: safeHtml`${renderMessage({ tone: 'ask', title, text })}<div class="columns columns-even">
${form}
${renderComponentFacts(view, component, componentWords.onPageNow)}
</div>`,
    };
    return this.tools.pages.toResponse(page, screen, 409);
  }
}
