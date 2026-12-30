import type { IComponent } from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { IComponentSection } from '../interfaces/i-component-section.js';
import type { IShortFormFault } from '../interfaces/i-short-form-fault.js';
import type { ComponentDetailsFormService } from './component-details-form.service.js';
import { renderStatus, renderTrouble } from './component-facts.function.js';
import type { ComponentStatusFormService } from './component-status-form.service.js';
import { renderComponentFilter } from './component-filter.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { list: words } = componentWords;

/** @returns the groups, empty ones included, and the components without one, in the page's order. */
function toSections({ groups, components }: IComponentScreenView): readonly IComponentSection[] {
  const membersOf = Map.groupBy(components, ({ groupId }) => groupId);
  const entries = [
    ...groups.map((group) => ({
      position: group.position,
      section: { group, components: membersOf.get(group.id) ?? [] },
    })),
    ...(membersOf.get(null) ?? []).map((component) => ({
      position: component.position,
      section: { group: null, components: [component] },
    })),
  ];
  const sections: IComponentSection[] = [];
  for (const { section } of entries.toSorted((a, b) => a.position - b.position)) {
    const last = sections.at(-1);
    if (section.group === null && last?.group === null) {
      last.components.push(...section.components);
    } else {
      sections.push(section);
    }
  }
  return sections;
}

/** Draws the list of the components, and the two short forms that add to it (F50, design appendix §D, screen 6). */
export class ComponentListContentService {
  /**
   * @param tools - what the screens of the components work with.
   * @param statusForms - draws the status of each row.
   * @param detailsForms - draws the fields of a new component.
   */
  constructor(
    private readonly tools: IComponentScreenTools,
    private readonly statusForms: ComponentStatusFormService,
    private readonly detailsForms: ComponentDetailsFormService,
  ) {}

  /**
   * Draws everything under the heading.
   *
   * @param view - the components as they are.
   * @param fault - what is wrong with one of the two short forms, when it was just sent.
   * @param isAdding - whether a component was just added: often there is a next one.
   * @returns the content; for somebody who may only look, the list alone.
   */
  renderContent(
    view: IComponentScreenView,
    fault: IShortFormFault | null,
    isAdding: boolean,
  ): SafeHtml {
    const sections = toSections(view);
    const panels = sections.map((section) => this.renderSection(view, section, sections.length));
    const rows =
      panels.length === 0
        ? safeHtml`<section class="panel"><p class="panel-body muted">${words.empty}</p></section>`
        : safeHtml`${panels}`;
    if (!view.isEditor) {
      return safeHtml`<div class="stack" data-filter-scope>${renderComponentFilter(view.components.length)}${rows}</div>`;
    }
    const isEmpty = view.components.length === 0;
    return safeHtml`<div class="columns">
<div class="stack">${isEmpty ? rows : this.renderStatusForm(view, rows)}</div>
<div class="stack">
${this.renderAddComponent(view, fault?.action === 'addComponent' ? fault : null, isAdding)}
${this.renderAddGroup(view, fault?.action === 'addGroup' ? fault : null)}
${this.renderOrderLink(view)}
</div>
</div>`;
  }

  /** @returns one form around all rows: each has its own button, and what every change carries is sent once. */
  private renderStatusForm(
    { page, member, components }: IComponentScreenView,
    rows: SafeHtml,
  ): SafeHtml {
    const { forms, changeForms } = this.tools;
    return safeHtml`<form class="stack" method="post" action="/components" autocomplete="off" data-filter-scope>
<p class="small muted">${words.explanation}<a href="/incidents/new">${words.reportInstead}</a>.</p>
${forms.renderToken(member)}${forms.renderHiddenFields(changeForms.createFields(page))}
${renderComponentFilter(components.length)}
${rows}
</form>`;
  }

  /** @returns a group with its components, or components without one. */
  private renderSection(
    view: IComponentScreenView,
    { group, components }: IComponentSection,
    sectionCount: number,
  ): SafeHtml {
    const isOnly = group === null && sectionCount === 1;
    const title = group?.name ?? (isOnly ? words.onPage : words.withoutGroup);
    const link =
      group === null
        ? ''
        : safeHtml`<a class="panel-link" href="/components/groups/${group.id}">${words.groupDetails}<span class="hidden-text">: ${group.name}</span></a>`;
    const content =
      components.length === 0
        ? safeHtml`<li><p>${words.groupEmpty}</p></li>`
        : safeHtml`${components.map((component) => this.renderRow(view, component))}`;
    return safeHtml`<section class="panel" data-filter-group><div class="panel-header"><h2 class="panel-title">${title}</h2>${link}</div>
<ul class="rows">${content}</ul></section>
`;
  }

  /** @returns one component: its name, what is wrong with it, and its status to change or to read. */
  private renderRow(view: IComponentScreenView, component: IComponent): SafeHtml {
    const status = view.isEditor
      ? this.statusForms.renderRowFields(component)
      : renderStatus(component.shownStatus);
    return safeHtml`<li class="row-wide" data-row="${component.id}" data-filter-item="${component.name}"><div><a class="row-title" href="/components/${component.id}">${component.name}</a>${renderTrouble(view, component)}</div>${status}</li>
`;
  }

  /** @returns the way to the other order. It is seldom used, so it stands last. */
  private renderOrderLink({ components, groups }: IComponentScreenView): SafeHtml | string {
    return components.length + groups.length > 1
      ? safeHtml`<a class="button button-secondary" href="/components?view=order">${words.changeOrder}</a>`
      : '';
  }

  private renderAddComponent(
    view: IComponentScreenView,
    fault: IShortFormFault | null,
    isAdding: boolean,
  ): SafeHtml {
    const { page, member } = view;
    return this.tools.forms.renderFoldedForm(
      words.addComponent,
      {
        path: '/components',
        member,
        hiddenFields: this.tools.changeForms.createFields(page, { action: 'addComponent' }),
        sections: [
          safeHtml`${this.detailsForms.renderName(fault?.name ?? '', fault?.error)}${this.detailsForms.renderGroup(view, '')}`,
        ],
        consequence: words.addComponentWill,
        buttonLabel: words.addComponentButton,
        isSecondary: view.components.length > 0,
      },
      view.components.length === 0 || fault !== null || isAdding,
    );
  }

  private renderAddGroup(
    { page, member }: IComponentScreenView,
    fault: IShortFormFault | null,
  ): SafeHtml {
    return this.tools.forms.renderFoldedForm(
      words.addGroup,
      {
        path: '/components',
        member,
        hiddenFields: this.tools.changeForms.createFields(page, { action: 'addGroup' }),
        sections: [this.detailsForms.renderName(fault?.name ?? '', fault?.error, 'groupName')],
        consequence: words.addGroupWill,
        buttonLabel: words.addGroupButton,
        isSecondary: true,
      },
      fault !== null,
    );
  }
}
