import type { IComponentGroup } from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import type { IChangeSetback } from '../interfaces/i-change-setback.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { IGroupDetails } from '../interfaces/i-group-details.js';
import { renderMessage } from './admin-message.function.js';
import type { ComponentDetailsFormService } from './component-details-form.service.js';
import { renderFact, renderStatus, toComponentPath } from './component-facts.function.js';
import { renderComponentFilter } from './component-filter.function.js';
import { renderConfirm } from './confirm-form.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { group: words, component: saveWords, fields } = componentWords;

const noErrors: ReadonlyMap<string, string> = new Map();

/** Draws what is under the heading of a group's screen (F50, design appendix §D, screen 6). */
export class ComponentGroupContentService {
  /**
   * @param tools - what the screens of the components work with.
   * @param detailsForms - draws the fields for the name and the description.
   */
  constructor(
    private readonly tools: IComponentScreenTools,
    private readonly detailsForms: ComponentDetailsFormService,
  ) {}

  /** @returns the address of a group's screen. */
  toPath({ id }: IComponentGroup): string {
    return `/components/groups/${id}`;
  }

  /** @returns the ids of the components in a group, in their order. */
  listMemberIds({ components }: IComponentScreenView, group: IComponentGroup): readonly string[] {
    return components.filter(({ groupId }) => groupId === group.id).map(({ id }) => id);
  }

  /**
   * Draws a group for somebody who may only look, and beside a change that was not saved.
   *
   * @param view - the components as they are.
   * @param group - the group.
   * @param title - the heading of the panel.
   * @returns the panel.
   */
  renderFacts(
    { components }: IComponentScreenView,
    group: IComponentGroup,
    title = saveWords.details,
  ): SafeHtml {
    const members = components.filter(({ groupId }) => groupId === group.id);
    const list =
      members.length === 0
        ? fields.nothing
        : safeHtml`<ul class="stack-small">${members.map(
            (component) =>
              safeHtml`<li class="row-trouble"><a href="${toComponentPath(component)}">${component.name}</a>${renderStatus(component.shownStatus)}</li>`,
          )}</ul>`;
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${title}</h2></div>
<dl class="details">${renderFact(fields.name, group.name)}${renderFact(fields.description, group.description ?? fields.nothing)}${renderFact(componentWords.list.title, list)}</dl></section>`;
  }

  /**
   * Draws the form of a group and the way to delete it.
   *
   * @param view - the components as they are.
   * @param group - the group.
   * @param details - the values.
   * @param errors - what is wrong with them, by the name of the field.
   * @returns the content.
   */
  renderForms(
    view: IComponentScreenView,
    group: IComponentGroup,
    details: IGroupDetails = this.toDetails(view, group),
    errors: ReadonlyMap<string, string> = noErrors,
  ): SafeHtml {
    const form = this.tools.forms.renderForm({
      path: this.toPath(group),
      member: view.member,
      hiddenFields: this.createSaveFields(view, group),
      sections: this.renderSections(view, group, details, errors),
      consequence: saveWords.saveWill,
      buttonLabel: saveWords.save,
    });
    return safeHtml`<div class="columns">
${form}
${this.renderPreview(view, group)}
</div>
${this.renderDelete(view, group, false)}`;
  }

  /**
   * Draws both versions of a group: the person's own, ready to be sent again, beside what is on the page.
   *
   * @param view - the components as they are.
   * @param group - the group.
   * @param details - what the person sent.
   * @param setback - why it was not saved. A text that only the other one changed gets the new value.
   * @returns the content.
   */
  renderBothVersions(
    view: IComponentScreenView,
    group: IComponentGroup,
    details: IGroupDetails,
    { title, text, untouchedFields }: IChangeSetback,
  ): SafeHtml {
    const present = Object.entries(this.toDetails(view, group));
    const taken = Object.fromEntries(present.filter(([name]) => untouchedFields.has(name)));
    const path = this.toPath(group);
    const form = this.tools.forms.renderForm({
      title: componentWords.yours,
      path,
      member: view.member,
      hiddenFields: this.createSaveFields(view, group),
      sections: this.renderSections(view, group, { ...details, ...taken }, noErrors),
      consequence: saveWords.saveWill,
      buttonLabel: saveWords.saveAnyway,
      wayOut: safeHtml`<a class="button button-quiet" href="${path}">${componentWords.leaveMineOut}</a>`,
    });
    return safeHtml`${renderMessage({ tone: 'ask', title, text })}<div class="columns columns-even">
${form}
${this.renderFacts(view, group, componentWords.onPageNow)}
</div>`;
  }

  /**
   * Draws the question about deleting by itself, when the person has to read it again.
   *
   * @param view - the components as they are.
   * @param group - the group.
   * @returns the content.
   */
  renderDeleteQuestion(view: IComponentScreenView, group: IComponentGroup): SafeHtml {
    return safeHtml`${this.renderFacts(view, group, componentWords.onPageNow)}
${this.renderDelete(view, group, true)}`;
  }

  private toDetails(view: IComponentScreenView, group: IComponentGroup): IGroupDetails {
    const { name, description } = group;
    return {
      name,
      description: description ?? '',
      componentIds: this.listMemberIds(view, group),
    };
  }

  private renderSections(
    { components, groups }: IComponentScreenView,
    group: IComponentGroup,
    { name, description, componentIds }: IGroupDetails,
    errors: ReadonlyMap<string, string>,
  ): readonly SafeHtml[] {
    const groupNames = new Map(groups.map((other) => [other.id, other.name]));
    const options = components.map((component) => {
      const otherName =
        component.groupId === group.id ? undefined : groupNames.get(component.groupId ?? '');
      const label =
        otherName === undefined ? component.name : words.inGroup(component.name, otherName);
      return { value: component.id, label };
    });
    const choice = {
      name: 'componentIds',
      label: words.components,
      options,
      chosen: componentIds,
      hint: words.componentsHint,
    };
    return [
      safeHtml`${this.detailsForms.renderName(name, errors.get('name'))}${this.detailsForms.renderDescription(description, errors.get('description'))}`,
      options.length === 0
        ? safeHtml`<p class="small muted">${words.noComponents}</p>`
        : safeHtml`<div data-filter-scope>${renderComponentFilter(options.length)}${this.tools.forms.renderCheckboxes(choice)}</div>`,
    ];
  }

  /** @returns the group the way readers of the page see it. */
  private renderPreview({ components }: IComponentScreenView, group: IComponentGroup): SafeHtml {
    const members = components.filter(({ groupId }) => groupId === group.id);
    const lines =
      members.length === 0
        ? safeHtml`<p class="placeholder">${componentWords.list.groupEmpty}</p>`
        : safeHtml`${members.map(
            ({ name, shownStatus }) =>
              safeHtml`<div class="preview-parts"><b>${name}</b>${renderStatus(shownStatus)}</div>`,
          )}`;
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${componentWords.readersSee}</h2></div>
<div class="panel-body"><div class="preview"><p class="preview-title" data-mirror="name">${group.name}</p><p class="muted" data-mirror="description">${group.description ?? ''}</p>${lines}</div></div></section>`;
  }

  private renderDelete(
    view: IComponentScreenView,
    group: IComponentGroup,
    isOpen: boolean,
  ): SafeHtml {
    return renderConfirm(this.tools.forms, {
      path: this.toPath(group),
      member: view.member,
      hiddenFields: this.tools.changeForms.createFields(view.page, { action: 'delete' }),
      summary: words.delete,
      question: words.deleteQuestion(group.name),
      text: words.deleteText(this.listMemberIds(view, group).length),
      buttonLabel: words.deleteIt,
      isOpen,
    });
  }

  /** @returns the hidden fields, with the components the person sees in the group. */
  private createSaveFields(
    view: IComponentScreenView,
    group: IComponentGroup,
  ): ReadonlyMap<string, string> {
    return this.tools.changeForms.createFields(view.page, {
      action: 'save',
      seenIds: this.listMemberIds(view, group).join(' '),
    });
  }
}
