import {
  type IComponent,
  IncidentState,
  type ITemplate,
  TemplateKind,
  templateStates,
} from '@stainlex/status';

import { incidentTextLimits } from '../constants/incident-text-limits.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { templateWords } from '../constants/template-words.constant.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { ITemplateDetails } from '../interfaces/i-template-details.js';
import { renderComponentFilter } from './component-filter.function.js';
import { renderConfirm } from './confirm-form.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { fields: labels, kinds, add, edit } = templateWords;

const path = '/templates';

/** Draws what is under the heading of the templates' screen (F50, design appendix §D, screen 12). */
export class TemplateContentService {
  /** @param tools - what the screens of the admin that change the page work with. */
  constructor(private readonly tools: IComponentScreenTools) {}

  /** @returns the details a new template starts with. */
  createDetails(): ITemplateDetails {
    return {
      ...{ name: '', title: '', body: '', componentIds: [] },
      ...{ kind: TemplateKind.incident, state: IncidentState.investigating },
    };
  }

  /** @returns the details of a template as its form shows them. */
  toDetails({ name, kind, title, body, state, componentIds }: ITemplate): ITemplateDetails {
    return { name, kind, title, body, state, componentIds };
  }

  /**
   * Draws the list.
   *
   * @param view - who looks.
   * @param templates - the templates by name.
   * @returns the panel.
   */
  renderList({ isEditor }: IComponentScreenView, templates: readonly ITemplate[]): SafeHtml {
    const rows = templates.map(({ id, name, kind, title }) => {
      const link = isEditor ? `${path}?edit=${id}` : null;
      const heading =
        link === null
          ? safeHtml`<span class="row-title">${name}</span>`
          : safeHtml`<a class="row-title" href="${link}">${name}</a>`;
      return safeHtml`<li class="row-wide"><div>${heading}<p class="small muted">${kinds[kind]}: ${title}</p></div></li>
`;
    });
    const content =
      templates.length === 0
        ? safeHtml`<div class="panel-body"><p class="muted">${templateWords.empty}</p></div>`
        : safeHtml`<ul class="rows">${rows}</ul>`;
    return safeHtml`<section class="panel"><h2 class="hidden-text">${templateWords.title}</h2>
${content}</section>`;
  }

  /**
   * Draws the form that adds a template, folded away.
   *
   * @param view - who looks, and the components.
   * @param details - what the fields hold.
   * @param errors - what is wrong with them, by the name of the field.
   * @returns the form.
   */
  renderAdd(
    view: IComponentScreenView,
    details: ITemplateDetails,
    errors: ReadonlyMap<string, string>,
  ): SafeHtml {
    const { forms, changeForms } = this.tools;
    const kind = {
      name: 'kind',
      label: labels.kind,
      options: Object.values(TemplateKind).map((value) => ({ value, label: kinds[value] })),
      chosen: [details.kind],
    };
    return forms.renderFoldedForm(
      add.title,
      {
        path,
        member: view.member,
        hiddenFields: changeForms.createFields(view.page, { action: 'create' }),
        sections: [
          this.renderTexts(details, errors, true),
          forms.renderSegments(kind),
          this.renderState(details),
          this.renderComponents(view.components, details),
        ],
        consequence: add.consequence,
        buttonLabel: add.button,
      },
      errors.size > 0,
    );
  }

  /**
   * Draws the form that changes a template.
   *
   * @param view - who looks, and the components.
   * @param template - the template.
   * @param details - what the fields hold.
   * @param errors - what is wrong with them, by the name of the field.
   * @returns the form.
   */
  renderEdit(
    view: IComponentScreenView,
    template: ITemplate,
    details: ITemplateDetails,
    errors: ReadonlyMap<string, string>,
  ): SafeHtml {
    const { forms, changeForms } = this.tools;
    return forms.renderForm({
      path,
      member: view.member,
      hiddenFields: changeForms.createFields(view.page, {
        action: 'save',
        templateId: template.id,
      }),
      sections: [
        this.renderTexts(details, errors, false),
        ...(template.kind === TemplateKind.incident ? [this.renderState(details)] : []),
        this.renderComponents(view.components, details),
      ],
      consequence: edit.consequence,
      buttonLabel: edit.button,
    });
  }

  /**
   * Draws the way to delete a template: folded away, and a question once it is opened (F50, look guide §8.3).
   *
   * @param view - who looks.
   * @param template - the template.
   * @returns the question.
   */
  renderDelete({ member, page }: IComponentScreenView, template: ITemplate): SafeHtml {
    return renderConfirm(this.tools.forms, {
      path,
      member,
      hiddenFields: this.tools.changeForms.createFields(page, {
        action: 'delete',
        templateId: template.id,
      }),
      summary: edit.delete,
      question: edit.deleteQuestion(template.name),
      text: edit.deleteText,
      buttonLabel: edit.deleteIt,
      isRecentSignInNeeded: false,
      isOpen: false,
    });
  }

  /** @returns the name, the title and the message. */
  private renderTexts(
    { name, title, body }: ITemplateDetails,
    errors: ReadonlyMap<string, string>,
    isFirst: boolean,
  ): SafeHtml {
    const { forms } = this.tools;
    const { name: nameLimit, message: bodyLimit } = incidentTextLimits;
    const texts = { isRequired: true, ...{ maxLength: nameLimit } };
    return safeHtml`${forms.renderTextField({ ...texts, name: 'name', label: labels.name, value: name, error: errors.get('name'), isFirst })}${forms.renderTextField({ ...texts, name: 'title', label: labels.title, value: title, error: errors.get('title') })}${forms.renderTextArea({ name: 'body', label: labels.body, hint: labels.bodyHint, value: body, error: errors.get('body'), isRequired: true, maxLength: bodyLimit, rowCount: 6 })}`;
  }

  /** @returns the states an incident can start in. */
  private renderState({ state }: ITemplateDetails): SafeHtml {
    return this.tools.forms.renderSegments({
      name: 'state',
      label: labels.state,
      hint: labels.stateHint,
      options: templateStates[TemplateKind.incident].map((value) => ({
        value,
        label: incidentWords.states[value] ?? '',
      })),
      chosen: [state],
    });
  }

  /** @returns the components to tick. */
  private renderComponents(
    components: readonly IComponent[],
    { componentIds }: ITemplateDetails,
  ): SafeHtml {
    if (components.length === 0) {
      return safeHtml`<p class="small muted">${labels.noComponents}</p>`;
    }
    const choice = {
      name: 'componentIds',
      label: labels.components,
      hint: labels.componentsHint,
      options: components.map(({ id, name }) => ({ value: id, label: name })),
      chosen: componentIds,
    };
    return safeHtml`<div data-filter-scope>${renderComponentFilter(components.length)}${this.tools.forms.renderCheckboxes(choice)}</div>`;
  }
}
