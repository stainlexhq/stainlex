import { ComponentStatus, type IComponent, type IWatchingCheck, pageWords } from '@stainlex/status';

import { checkWords as words } from '../constants/check-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { ICheckChoice } from '../interfaces/i-check-choice.js';
import type { ICheckStanding } from '../interfaces/i-check-standing.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { IFormOption } from '../interfaces/i-form-field.js';
import type { IMonitorView } from '../interfaces/i-monitor-view.js';
import { renderIcon } from './admin-icon.function.js';
import { toComponentPath } from './component-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText } from './sent-form.function.js';

/** What a check's failure can mean, the worst last; first, what follows from all of them. */
const statusOptions: readonly IFormOption[] = [
  { value: '', label: words.asTheRule },
  ...[
    ComponentStatus.degradedPerformance,
    ComponentStatus.partialOutage,
    ComponentStatus.majorOutage,
  ].map((status) => ({ value: status, label: pageWords.statuses[status].label })),
];

/** @returns the name of the list that says what a check's failure means. */
function toStatusField(checkName: string): string {
  return `checkStatus-${checkName}`;
}

/** @returns how a check stands, as its mark and its words. */
function renderStanding({ mark, text }: ICheckStanding): SafeHtml {
  return safeHtml`<span class="state state-${mark}">${renderIcon(mark)}${text}</span>`;
}

/** Draws and reads the list "Checks that watch this" on a component's screen (F50, design part 2 §6.3). */
export class ComponentCheckFormService {
  /** @param tools - what the screens of the components work with. */
  constructor(private readonly tools: IComponentScreenTools) {}

  /**
   * Draws the panel: the checks to tick for an editor, the ones that are ticked for anybody else.
   *
   * @param view - the components as they are.
   * @param component - the component.
   * @param sentChecks - the checks somebody ticked and could not save; without them, those that watch the component.
   * @returns the panel.
   */
  async renderPanel(
    view: IComponentScreenView,
    component: IComponent,
    sentChecks?: readonly IWatchingCheck[],
  ): Promise<SafeHtml> {
    const monitor = await this.tools.monitorViews.readView(view.page);
    const checks = sentChecks ?? this.listOwnChecks(monitor, component);
    if (!view.isEditor) {
      return this.renderFrame(this.renderFacts(monitor, checks));
    }
    if (monitor.choices.length === 0) {
      return this.renderFrame(this.renderNothingToTick(monitor));
    }
    return this.renderForm(view, component, monitor, checks);
  }

  /**
   * Reads the ticked checks of a sent form.
   *
   * @param form - the form.
   * @returns the checks, each once.
   * @throws {RequestRefusedException} 400 when the form is not one of ours.
   */
  readChecks(form: FormData): IWatchingCheck[] {
    const names = new Set(form.getAll('check').filter((name) => typeof name === 'string'));
    return [...names].map((checkName) => {
      const text = readText(form, toStatusField(checkName));
      const option = statusOptions.find(({ value }) => value === text);
      if (option === undefined || checkName === '') {
        throw new RequestRefusedException(400);
      }
      const fixedStatus =
        Object.values(ComponentStatus).find((status: string) => status === text) ?? null;
      return { checkName, fixedStatus };
    });
  }

  private listOwnChecks({ choices }: IMonitorView, { id }: IComponent): IWatchingCheck[] {
    return choices.flatMap(({ watched }) =>
      watched.filter(({ componentId }) => componentId === id),
    );
  }

  /** @returns the checks to tick: those of this component, then the free ones, then folded away those of the others. */
  private renderForm(
    view: IComponentScreenView,
    component: IComponent,
    monitor: IMonitorView,
    checks: readonly IWatchingCheck[],
  ): SafeHtml {
    const { forms, changeForms } = this.tools;
    const isTicked = ({ checkName }: ICheckChoice): boolean =>
      checks.some((check) => check.checkName === checkName);
    const renderRows = (choices: readonly ICheckChoice[]): SafeHtml =>
      safeHtml`<ul class="rows">${choices.map((choice) => this.renderRow(view, component, choice, checks))}</ul>
`;
    const own = monitor.choices.filter(isTicked);
    const unticked = monitor.choices.filter((choice) => !isTicked(choice));
    const free = unticked.filter(({ watched }) => watched.length === 0);
    const others = unticked.filter(({ watched }) => watched.length > 0);
    const freeRows =
      free.length === 0
        ? ''
        : safeHtml`<p class="check-note">${words.free}</p>
${renderRows(free)}`;
    const otherRows =
      others.length === 0
        ? ''
        : safeHtml`<details class="check-others"><summary>${renderIcon('chevron')}${words.others(others.length)}</summary>
${renderRows(others)}</details>
`;
    return safeHtml`<form class="panel" method="post" action="${toComponentPath(component)}" autocomplete="off">
<div class="panel-header"><h2 class="panel-title">${words.title}</h2></div>
${forms.renderToken(view.member)}${forms.renderHiddenFields(changeForms.createFields(view.page, { action: 'checks' }))}
<p class="check-note">${words.rule}</p>
${own.length === 0 ? '' : renderRows(own)}${freeRows}${otherRows}<div class="form-send"><p>${words.saveWill}</p><button class="button button-secondary">${words.save}</button></div>
</form>`;
  }

  /** @returns one check: its box, how it stands, and, once it is ticked, what its failure means. */
  private renderRow(
    { components }: IComponentScreenView,
    { id }: IComponent,
    { checkName, standing, watched }: ICheckChoice,
    checks: readonly IWatchingCheck[],
  ): SafeHtml {
    const check = checks.find((one) => one.checkName === checkName);
    const chosen: string = check?.fixedStatus ?? '';
    const field = toStatusField(checkName);
    const options = statusOptions.map(
      ({ value, label }) =>
        safeHtml`<option value="${value}"${value === chosen ? ' selected' : ''}>${label}</option>`,
    );
    const otherNames = components
      .filter((one) => one.id !== id && watched.some(({ componentId }) => componentId === one.id))
      .map(({ name }) => name);
    const others =
      otherNames.length === 0
        ? ''
        : safeHtml`<span>${words.watches} ${otherNames.join(', ')}</span>`;
    return safeHtml`<li class="row-wide check-row"><div><label class="choice"><input type="checkbox" name="check" value="${checkName}"${check === undefined ? '' : ' checked'}>${checkName}</label><p class="row-trouble">${renderStanding(standing)}${others}</p></div><div class="row-fields"><label class="sub-label" for="${field}">${words.whenItFails}<span class="hidden-text">: ${checkName}</span></label><select class="input" id="${field}" name="${field}">${options}</select></div></li>
`;
  }

  /** @returns the checks that watch the component, for somebody who may only look. */
  private renderFacts({ choices }: IMonitorView, checks: readonly IWatchingCheck[]): SafeHtml {
    const own = choices.filter(({ checkName }) =>
      checks.some((check) => check.checkName === checkName),
    );
    return own.length === 0
      ? safeHtml`<p class="panel-body muted">${words.none}</p>`
      : safeHtml`<ul class="rows">${own.map(
          ({ checkName, standing }) =>
            safeHtml`<li><span class="row-title">${checkName}</span>${renderStanding(standing)}</li>
`,
        )}</ul>`;
  }

  /** @returns why there is no check to tick, and what to do. */
  private renderNothingToTick({ isConnected, hasFeed }: IMonitorView): SafeHtml {
    if (hasFeed) return safeHtml`<p class="panel-body muted">${words.noChecks}</p>`;
    const [title, text] = isConnected
      ? [words.noFeedTitle, words.noFeed]
      : [words.notConnectedTitle, words.notConnected];
    return safeHtml`<p class="check-note"><b>${title}</b> ${text} ${words.storeRule}</p>`;
  }

  private renderFrame(content: SafeHtml): SafeHtml {
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.title}</h2></div>
${content}</section>`;
  }
}
