import type { ILinkedPage } from '@stainlex/status';

import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import { componentWords } from '../constants/component-words.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import type { ITextField } from '../interfaces/i-form-field.js';
import type {
  ILinkedPageFault,
  ILinkedPageGroup,
  ILinkedPageListState,
  ILinkedPageScreenTools,
  ILinkedPageScreenView,
} from '../interfaces/i-linked-page-screen.js';
import {
  describeNews,
  linkedPageListPath,
  renderShownState,
  resolveShown,
  toHost,
  toLinkedPagePath,
} from './linked-page-facts.function.js';
import { arrangeLinkedPages } from './linked-page-order.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { list: words } = linkedPageWords;

/** Draws the list of the status hub and the short forms beside it (F50, hub design H3.4 and H7). */
export class LinkedPageListContentService {
  /** @param tools - draws the forms. */
  constructor(private readonly tools: Pick<ILinkedPageScreenTools, 'forms' | 'changeForms'>) {}

  /**
   * Draws everything under the heading.
   *
   * @param view - the list as it is.
   * @param state - its title, and what the person is about to change.
   * @returns the content; for somebody who may only look, the list alone.
   */
  renderContent(view: ILinkedPageScreenView, state: ILinkedPageListState): SafeHtml {
    const groups = arrangeLinkedPages(view.lines);
    const isOneList = groups.length === 1;
    const panels =
      groups.length === 0
        ? safeHtml`<section class="panel"><p class="panel-body muted">${words.empty}</p></section>`
        : safeHtml`${groups.map((group) => this.renderGroup(view, group, state, isOneList))}`;
    const list = safeHtml`<div class="stack"><p class="small muted">${words.explanation}</p>
${panels}</div>`;
    return view.isEditor
      ? safeHtml`<div class="columns">${list}
<div class="stack">${this.renderLookUp(view, state.fault)}
${this.renderTitle(view, state)}</div></div>`
      : list;
  }

  /** @returns the way to the other order, beside the heading; `null` while there is nothing to put in order. */
  renderOrderLink({ isEditor, lines }: ILinkedPageScreenView): SafeHtml | null {
    return isEditor && lines.length > 1
      ? safeHtml`<a class="button button-secondary" href="${linkedPageListPath}?view=order">${words.changeOrder}</a>`
      : null;
  }

  /** @returns a group with its lines, or lines without one; before it the form for another name, when it is to get one. */
  private renderGroup(
    view: ILinkedPageScreenView,
    { groupName, lines }: ILinkedPageGroup,
    state: ILinkedPageListState,
    isOneList: boolean,
  ): SafeHtml {
    const isRenamed = groupName !== null && lines.some(({ id }) => id === state.renamedLineId);
    const form = isRenamed ? this.renderRename(view, groupName, state) : '';
    const title = groupName ?? (isOneList ? words.onPage : words.withoutGroup);
    const link = isRenamed || !view.isEditor ? '' : renderRenameLink(groupName, lines);
    return safeHtml`${form}<section class="panel"><div class="panel-header"><h2 class="panel-title">${title}</h2>${link}</div><ul class="rows">
${lines.map((line) => this.renderLine(view, line))}</ul></section>
`;
  }

  /** @returns one line: its name, its address, what there is to know, and its state. */
  private renderLine(view: ILinkedPageScreenView, line: ILinkedPage): SafeHtml {
    const news = describeNews(view, line);
    const text = news === '' ? toHost(line.url) : `${toHost(line.url)}. ${news}`;
    return safeHtml`<li><div><a class="row-title" href="${toLinkedPagePath(line)}">${line.name}</a><p>${text}</p></div>${renderShownState(resolveShown(view, line))}</li>
`;
  }

  /** @returns the box for the addresses. */
  private renderLookUp(
    { page, member }: ILinkedPageScreenView,
    fault: ILinkedPageFault | null,
  ): SafeHtml {
    const { forms, changeForms } = this.tools;
    return forms.renderForm({
      title: words.add,
      path: linkedPageListPath,
      member,
      hiddenFields: changeForms.createFields(page, { action: 'lookUp' }),
      sections: [
        forms.renderTextArea({
          name: 'addresses',
          label: words.addresses,
          hint: words.addressesHint,
          placeholder: words.addressExample,
          ...{ isRequired: true, rowCount: 5 },
          ...readTyped(fault, 'lookUp', ''),
        }),
      ],
      consequence: words.lookUpWill,
      buttonLabel: words.lookUp,
    });
  }

  /** @returns the field for what readers see above the list. */
  private renderTitle(
    { page, member }: ILinkedPageScreenView,
    { fault, title }: ILinkedPageListState,
  ): SafeHtml {
    const { forms, changeForms } = this.tools;
    return forms.renderForm({
      title: words.onPage,
      path: linkedPageListPath,
      member,
      hiddenFields: changeForms.createFields(page, { action: 'title' }),
      sections: [
        forms.renderTextField({
          name: 'title',
          label: words.titleLabel,
          hint: words.titleHint,
          ...{ isRequired: false, maxLength: componentTextLimits.name },
          ...readTyped(fault, 'title', title),
        }),
      ],
      consequence: words.soon,
      buttonLabel: words.save,
      isSecondary: true,
    });
  }

  /** @returns the form for another name of a group. */
  private renderRename(
    { page, member }: ILinkedPageScreenView,
    groupName: string,
    { fault, renamedLineId }: ILinkedPageListState,
  ): SafeHtml {
    const { forms, changeForms } = this.tools;
    const others = { action: 'renameGroup', groupOf: renamedLineId ?? '' };
    return safeHtml`${forms.renderForm({
      title: words.renameTitle(groupName),
      path: linkedPageListPath,
      member,
      hiddenFields: changeForms.createFields(page, others),
      sections: [
        forms.renderTextField({
          name: 'groupName',
          label: words.renameLabel,
          hint: words.renameHint,
          ...{ isRequired: true, isFirst: fault === null, maxLength: componentTextLimits.name },
          ...readTyped(fault, 'renameGroup', groupName),
        }),
      ],
      consequence: words.soon,
      buttonLabel: words.save,
      wayOut: safeHtml`<a class="button button-quiet" href="${linkedPageListPath}">${componentWords.keepIt}</a>`,
    })}
`;
  }
}

/** @returns the way to another name of a group; nothing for lines without one. */
function renderRenameLink(
  groupName: string | null,
  [firstLine]: readonly ILinkedPage[],
): SafeHtml | string {
  if (groupName === null || firstLine === undefined) return '';
  const path = `${linkedPageListPath}?rename=${firstLine.id}`;
  return safeHtml`<a class="panel-link" href="${path}">${words.rename}<span class="hidden-text">: ${groupName}</span></a>`;
}

/** @returns what stands in a field: what was typed when its form came back, else what is saved. */
function readTyped(
  fault: ILinkedPageFault | null,
  action: ILinkedPageFault['action'],
  saved: string,
): Pick<ITextField, 'error' | 'value'> {
  if (fault?.action !== action) return { value: saved };
  const { error, value } = fault;
  return error === undefined ? { value } : { value, error };
}
