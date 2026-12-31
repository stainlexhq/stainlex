import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import type { IFoundRow } from '../interfaces/i-found-linked-page.js';
import type {
  ILinkedPageScreenTools,
  ILinkedPageScreenView,
} from '../interfaces/i-linked-page-screen.js';
import {
  groupSuggestionsId,
  linkedPageListPath,
  renderGroupSuggestions,
  renderLinkedState,
  toFoundFieldNames,
  toHost,
} from './linked-page-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { found: words } = linkedPageWords;

/** @returns whether a page will be added as it is, with its state. */
function isReady({ found, name }: IFoundRow): boolean {
  return found.refusal === null && name !== null;
}

/** Draws what a look-up found, to change it and to add it (F50, hub design H7). */
export class LinkedPageFoundContentService {
  /** @param tools - draws the forms. */
  constructor(private readonly tools: Pick<ILinkedPageScreenTools, 'forms' | 'changeForms'>) {}

  /** @returns the heading: how many of the pages gave a state. */
  toTitle(rows: readonly IFoundRow[]): string {
    return words.title(rows.filter(isReady).length, rows.length);
  }

  /**
   * Draws everything under the heading.
   *
   * @param view - the list as it is.
   * @param rows - the addresses, with what the person filled in.
   * @returns the content. Without a page that can be added it has no button.
   */
  renderContent(view: ILinkedPageScreenView, rows: readonly IFoundRow[]): SafeHtml {
    const readyCount = rows.filter(isReady).length;
    const isFormNeeded = rows.some(({ found }) => found.refusal === null);
    const drawn = safeHtml`${rows.map((row) => this.renderRow(row))}`;
    const hint =
      readyCount === 0 ? '' : safeHtml`<span class="small muted">${words.changeable}</span>`;
    return safeHtml`<div class="columns"><div class="stack"><section class="panel"><div class="panel-header"><h2 class="panel-title">${readyCount === 0 ? words.nothingReady : words.ready}</h2>${hint}</div>
${isFormNeeded ? this.renderForm(view, drawn, readyCount) : drawn}</section></div>
${readyCount === 0 ? '' : this.renderPreview(rows)}</div>`;
  }

  private renderForm(view: ILinkedPageScreenView, drawn: SafeHtml, readyCount: number): SafeHtml {
    const { forms, changeForms } = this.tools;
    const fields = changeForms.createFields(view.page, { action: 'add' });
    return safeHtml`<form method="post" action="${linkedPageListPath}" autocomplete="off">${forms.renderToken(view.member)}${forms.renderHiddenFields(fields)}${renderGroupSuggestions(view)}
${drawn}<div class="form-send"><p>${words.addWill}</p><button class="button">${words.add(readyCount)}</button></div></form>`;
  }

  /** @returns one address: its state and its fields, the offer of a link, or why it cannot be added. */
  private renderRow(row: IFoundRow): SafeHtml {
    const { refusal, typedUrl } = row.found;
    const head = renderHead(row);
    if (refusal !== null) {
      return safeHtml`<div class="found-row">${head}<p>${refusal}</p></div>
`;
    }
    const fields = row.name === null ? this.renderLinkOffer(row) : this.renderFields(row);
    return safeHtml`<div class="found-row"><input type="hidden" name="address" value="${typedUrl}">${head}${fields}</div>
`;
  }

  private renderFields({ found, groupError, groupName, name, nameError }: IFoundRow): SafeHtml {
    const { forms } = this.tools;
    const names = toFoundFieldNames(found.typedUrl);
    const { name: maxLength } = componentTextLimits;
    const nameField = forms.renderTextField({
      ...{ name: names.name, label: words.name, value: name ?? '' },
      ...{ maxLength, isRequired: true },
      ...(nameError === undefined ? {} : { error: nameError }),
    });
    const groupField = forms.renderTextField({
      ...{ name: names.group, label: words.group, value: groupName },
      ...{ maxLength, isRequired: false, suggestionsId: groupSuggestionsId },
      ...(groupError === undefined ? {} : { error: groupError }),
    });
    return safeHtml`<div class="field-row">${nameField}${groupField}</div>`;
  }

  /** @returns why there is no state, and the box that adds the page all the same. */
  private renderLinkOffer({ found, isLinkOnly }: IFoundRow): SafeHtml {
    const box = this.tools.forms.renderSwitch({
      name: toFoundFieldNames(found.typedUrl).link,
      label: words.linkOnly,
      isOn: isLinkOnly,
    });
    return safeHtml`<p>${words.noState}</p>${box}`;
  }

  /** @returns the lines as readers will see them. The script keeps the names in step with the fields. */
  private renderPreview(rows: readonly IFoundRow[]): SafeHtml {
    const lines = rows.flatMap((row) =>
      isReady(row)
        ? [
            safeHtml`<li><b data-mirror="${toFoundFieldNames(row.found.typedUrl).name}">${row.name ?? ''}</b>${renderFoundState(row)}</li>`,
          ]
        : [],
    );
    return safeHtml`<div class="stack"><section class="panel"><div class="panel-header"><h2 class="panel-title">${words.readersSee}</h2></div><div class="panel-body"><ul class="preview preview-list">${lines}</ul></div><p class="panel-footer">${words.onlyThis}</p></section></div>`;
  }
}

/** @returns the state that a page gave; nothing for one that gave none, or was not asked again. */
function renderFoundState({ found: { answer } }: IFoundRow): SafeHtml | string {
  const state = answer?.state ?? null;
  return state === null ? '' : renderLinkedState(state);
}

/** @returns the address, where it leads, and its state. */
function renderHead(row: IFoundRow): SafeHtml {
  const { refusal, typedUrl, url } = row.found;
  const from = toHost(typedUrl);
  const address = url === typedUrl ? from : words.leadsTo(from, toHost(url));
  return safeHtml`<div class="found-head"><span class="muted">${address}</span>${refusal === null ? renderFoundState(row) : ''}</div>`;
}
