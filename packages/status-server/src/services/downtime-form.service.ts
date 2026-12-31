import { buildUsualMessage, type IComponent, IncidentState } from '@stainlex/status';

import { describeDowntimeTold, findDowntimeNews } from '../browser/tell-text.js';
import {
  componentsToTick,
  downtimesInList,
  runningStates,
} from '../constants/downtime-choices.constant.js';
import { downtimeWords } from '../constants/downtime-words.constant.js';
import { tellWords } from '../browser/tell-words.js';
import { incidentTextLimits } from '../constants/incident-text-limits.constant.js';
import type { IDowntimeFormParts } from '../interfaces/i-downtime-form-parts.js';
import type { IDowntimeFormState } from '../interfaces/i-downtime-form-state.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type {
  IDowntimeNewsParts,
  IDowntimeSpread,
  IDowntimeTellPlan,
  IDowntimeTold,
} from '../interfaces/i-downtime-telling.js';
import type { IDowntimeValues } from '../interfaces/i-downtime-values.js';
import type { ITellOffer } from '../interfaces/i-tell-offer.js';
import { renderIcon } from './admin-icon.function.js';
import { isRunning, toDowntimePath, toNewDraftName } from './downtime-facts.function.js';
import { renderDowntimeEnd } from './downtime-form-end.function.js';
import {
  listChosenNames,
  listOfferedComponents,
  type tellNames,
  toSeenFields,
} from './downtime-values.function.js';
import { renderZoneData, renderZoneMarker } from './person-zone.function.js';
import { renderComponentFilter } from './component-filter.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { renderAudience, tellFields } from './tell-form.function.js';

const { fields: labels } = downtimeWords;

/** What the form says of telling people. */
interface IFormTelling {
  /** How it stands. */
  offer: ITellOffer | null;
  /** When people were last told; `null` when they never were. */
  newsMs: number | null;
  /** What a component that joins does; `null` when nobody was to hear of the downtime. */
  spread: IDowntimeSpread | null;
  /** The texts. */
  told: IDowntimeTold;
}

/** Draws the form that adds or changes downtime (F50, design part 2 §8.1). It works without a script. */
export class DowntimeFormService {
  /** @param parts - what it is drawn with. */
  constructor(private readonly parts: IDowntimeFormParts) {}

  /**
   * Draws the form with what readers will see beside it.
   *
   * @param view - who looks, in which zone, and the page.
   * @param state - the form.
   * @returns both, side by side where there is room.
   */
  async renderForm(view: IDowntimeScreenView, state: IDowntimeFormState): Promise<SafeHtml> {
    const { downtime, isFresh } = state;
    const isBegun = downtime !== null && isRunning(downtime);
    const { newsMs, offer, spread, told } = await this.findTelling(view, state);
    const isOffered = typeof offer?.count === 'number';
    const settings = isBegun
      ? safeHtml`<div class="form-section">${this.renderSwitches(state, isBegun, isOffered)}</div>`
      : this.renderMore(view, state, isOffered);
    const audience = isBegun ? null : await this.parts.tells.findAudience(view.page.id);
    return safeHtml`${isFresh ? renderZoneMarker() : ''}<div class="columns">
<form class="panel" method="post" action="${toDowntimePath(downtime)}" autocomplete="off" data-incident data-downtime${renderZoneData(view)}${renderScriptData(view, state, newsMs, spread)}>
${this.renderHidden(view, state)}${renderAudience(audience)}${await this.renderPlanned(view, state)}
<div class="form-section">${this.renderName(state)}</div>
${isBegun ? '' : this.renderParts(view, state)}
${this.parts.whens.renderWhen(view, state, isBegun)}
${settings}
${renderDowntimeEnd(view, state, told)}
</form>
<div class="stack">${state.aside ?? this.parts.previews.renderBeside(view, state, told)}</div>
</div>`;
  }

  /** @returns whom saving the form tells, and whom the clock tells later: not always the same people. */
  private async findTelling(
    view: IDowntimeScreenView,
    state: IDowntimeFormState,
  ): Promise<IFormTelling> {
    const { tells } = this.parts;
    const { downtime, seen, values } = state;
    const [newsMs, spread] =
      downtime === null
        ? [null, null]
        : await Promise.all([tells.findNewsTime(downtime.id), tells.findSpread(downtime.id)]);
    const plan = toTellPlan(view, state);
    const now = toNewsParts(values);
    const isNewsTold = downtime !== null && plan.isTelling;
    const news = findDowntimeNews(now, isNewsTold ? toNewsParts(seen) : null, spread);
    const { hasNews, isJoining, toldComponentIds } = news;
    const offer = await tells.findOffer(view.page.id, news.componentIds, toldComponentIds);
    const later =
      news.componentIds.length === now.componentIds.length && toldComponentIds === null
        ? offer
        : await tells.findOffer(view.page.id, now.componentIds, null);
    const told = describeDowntimeTold(
      offer,
      { ...plan, newsMs, hasNews, isJoining, laterCount: later?.count ?? 0 },
      values.parts !== '',
    );
    return { offer, newsMs, spread, told };
  }

  /** @returns what the form sends without showing it. */
  private renderHidden(
    { page, member, zone }: IDowntimeScreenView,
    state: IDowntimeFormState,
  ): SafeHtml {
    const { check, seen, changeId, downtime, values } = state;
    const isBegun = downtime !== null && isRunning(downtime);
    const fields = this.parts.changeForms.createFields(
      { ...page, revision: state.seenRevision },
      {
        ...toSeenFields(seen),
        zone: zone.zoneId,
        readBack: check.reading.readBack,
        seenOverlaps: check.overlaps.map(({ id }) => id).join(' '),
        ...(downtime === null ? {} : { action: 'change' }),
        ...(changeId === undefined ? {} : { changeId }),
        // What is settled is sent all the same, so that the window reads as a whole.
        ...(isBegun
          ? {
              part: values.parts,
              startDate: values.startDate,
              startTime: values.startTime,
              isStarting: values.isStarting,
              isTelling: values.isTelling,
              isReminding: values.isReminding,
              isTellingStart: values.isTellingStart,
            }
          : {}),
      },
    );
    return safeHtml`${this.parts.forms.renderToken(member)}${this.parts.forms.renderHiddenFields(fields)}`;
  }

  /** @returns the other downtime that is planned or running, for the script: it cannot ask the server while somebody types. */
  private async renderPlanned(
    { page }: IDowntimeScreenView,
    { downtime }: IDowntimeFormState,
  ): Promise<SafeHtml> {
    const planned = await this.parts.content.downtimes.list(page.id, {
      states: [IncidentState.scheduled, ...runningStates],
      limit: downtimesInList,
      isLatestFirst: false,
    });
    const others = planned.filter(({ id }) => id !== downtime?.id);
    return safeHtml`${others.map(
      ({ id, name, scheduledFor, scheduledUntil, components }) =>
        safeHtml`<template data-planned="${id}" data-name="${name}" data-start="${scheduledFor}" data-end="${scheduledUntil}" data-parts="${components.map((one) => one.id).join(' ')}"></template>`,
    )}`;
  }

  private renderName({ values, check }: IDowntimeFormState): SafeHtml {
    const error = check.errors.get('name');
    return this.parts.forms.renderTextField({
      ...{ name: 'name', label: labels.name, value: values.name, isRequired: true },
      maxLength: incidentTextLimits.name,
      ...(error === undefined ? {} : { error }),
    });
  }

  /** @returns the components to tick, "Everything" last. A long list folds; what is ticked in its fold opens it. */
  private renderParts(view: IDowntimeScreenView, state: IDowntimeFormState): SafeHtml | string {
    const { values, seen, check } = state;
    const offered = listOfferedComponents(view.components, seen.parts);
    if (offered.length === 0) {
      return '';
    }
    const ticked = new Set(values.parts.split(' '));
    const error = check.errors.get('part');
    const focusedId = error === undefined ? null : offered[0]?.id;
    const renderChoice = ({ id, name }: IComponent): SafeHtml =>
      safeHtml`<label class="choice" data-filter-item="${name}"><input type="checkbox" name="part" value="${id}"${ticked.has(id) ? ' checked' : ''}${id === focusedId ? ' autofocus' : ''}>${name}</label>
`;
    const isAll = offered.every(({ id }) => ticked.has(id));
    const folded = offered.slice(componentsToTick);
    const isUnfolded = folded.some(({ id }) => ticked.has(id)) && !isAll;
    const more = renderFoldedParts(folded.map(renderChoice), isUnfolded);
    const everything = offered.length === 1 ? '' : renderEverything(isAll);
    return safeHtml`<fieldset class="form-section" data-filter-scope${error === undefined ? '' : safeHtml` aria-describedby="part-error"`}><legend class="hidden-text">${labels.parts}</legend>
<div><p class="label" aria-hidden="true">${labels.parts}</p>
${renderComponentFilter(offered.length)}<div class="part-choices">${offered.slice(0, componentsToTick).map(renderChoice)}${everything}</div>${more}${this.parts.fields.renderError('part', error)}</div></fieldset>`;
  }

  /** @returns the text for readers and what happens at the end, folded away: both have a good default. */
  private renderMore(
    view: IDowntimeScreenView,
    state: IDowntimeFormState,
    isOffered: boolean,
  ): SafeHtml {
    const { values, check, downtime } = state;
    const error = check.errors.get('message');
    const isNew = downtime === null;
    const usual = isNew ? buildUsualMessage(listChosenNames(view.components, values)) : '';
    const message = this.parts.forms.renderTextArea({
      ...{ name: 'message', label: labels.message, isRequired: false },
      hint: isNew ? labels.messageHint : labels.newMessageHint,
      value: values.message === '' ? usual : values.message,
      ...{ maxLength: incidentTextLimits.message, rowCount: 3 },
      ...(error === undefined ? {} : { error }),
    });
    return safeHtml`<details class="form-section form-more"${error === undefined ? '' : ' open'}><summary>${renderIcon('chevron')}${labels.more}</summary>
<div class="form-more-body">${message}
${this.renderSwitches(state, false, isOffered)}</div></details>`;
  }

  /**
   * @returns what happens by itself, each with its switch, and what people are told, when they can be. Once it has begun, only the
   *   end is left.
   */
  private renderSwitches(
    { values, downtime }: IDowntimeFormState,
    isBegun: boolean,
    isOffered: boolean,
  ): SafeHtml {
    const renderSwitch = (name: 'isStarting' | 'isEnding' | 'isReleasing'): SafeHtml =>
      this.parts.forms.renderSwitch({ name, label: labels[name], isOn: values[name] !== '' });
    const renderTell = (name: (typeof tellNames)[number], label: string): SafeHtml | string =>
      isOffered ? this.parts.forms.renderSwitch({ name, label, isOn: values[name] !== '' }) : '';
    const { downtime: tellLabels } = tellWords;
    const nowLabel = downtime === null ? tellLabels.isTelling : tellLabels.isTellingOfMessage;
    const before =
      isOffered && !isBegun
        ? safeHtml`<div><p class="sub-label">${tellLabels.beforeLabel}</p>${renderTell('isTelling', nowLabel)}${renderTell('isReminding', tellLabels.isReminding)}</div>
`
        : '';
    const offered = isOffered
      ? safeHtml`<input type="hidden" name="${tellFields.offered}" value="yes">`
      : '';
    const start = isBegun
      ? ''
      : safeHtml`${before}<div><p class="sub-label">${labels.atStart}</p>${renderSwitch('isStarting')}${renderTell('isTellingStart', tellLabels.isTellingStart)}</div>
`;
    return safeHtml`<fieldset><legend class="label">${labels.byItself}</legend>${offered}
<div class="switches">
${start}<div><p class="sub-label">${labels.atEnd}</p>${renderSwitch('isEnding')}${renderSwitch('isReleasing')}<p class="hint">${labels.isReleasingHint}</p>${renderTell('isTellingEnd', tellLabels.isTellingEnd)}</div>
</div></fieldset>`;
  }
}

/**
 * @returns what the script needs to know: that the downtime is new, and by which name it keeps what is typed; or when people were
 *   last told of the one there is, and whom a component that joins tells.
 */
function renderScriptData(
  view: IDowntimeScreenView,
  { downtime, isFresh }: IDowntimeFormState,
  newsMs: number | null,
  spread: IDowntimeSpread | null,
): SafeHtml | string {
  if (downtime === null) {
    return safeHtml` data-new data-draft="${toNewDraftName(view)}"${isFresh ? ' data-draft-fresh' : ''}`;
  }
  const news = newsMs === null ? '' : safeHtml` data-news="${newsMs}"`;
  return spread === null ? news : safeHtml`${news} data-spread="${JSON.stringify(spread)}"`;
}

/** @returns what people can be told of when the form is saved. */
function toNewsParts({ message, parts }: IDowntimeValues): IDowntimeNewsParts {
  return { message, componentIds: parts === '' ? [] : parts.split(' ') };
}

/** @returns what the form says of telling people, by its fields alone. */
function toTellPlan(
  { nowMs }: IDowntimeScreenView,
  { check, downtime, values }: IDowntimeFormState,
): Omit<IDowntimeTellPlan, 'hasNews' | 'isJoining' | 'newsMs'> {
  const { window } = check.reading;
  // Once it runs, a new time is all that can be said, and nobody is told of that alone.
  const isBegun = downtime !== null && isRunning(downtime);
  return {
    ...{ startMs: window === null ? null : Date.parse(window.start.moment), nowMs },
    ...{ isNew: downtime === null, isTelling: values.isTelling !== '' && !isBegun },
    telling: {
      isReminding: values.isReminding !== '' && !isBegun,
      isTellingStart: values.isTellingStart !== '' && !isBegun,
      isTellingEnd: values.isTellingEnd !== '',
    },
  };
}

/** @returns the box that ticks all components. */
function renderEverything(isTicked: boolean): SafeHtml {
  return safeHtml`<label class="choice"><input type="checkbox" name="all"${isTicked ? ' checked' : ''}>${labels.everything}</label>`;
}

/** @returns the choices that a long list folds away; nothing when the list is short. */
function renderFoldedParts(choices: readonly SafeHtml[], isUnfolded: boolean): SafeHtml | string {
  return choices.length === 0
    ? ''
    : safeHtml`<details class="form-more"${isUnfolded ? ' open' : ''}><summary class="hint">${renderIcon('chevron')}${labels.moreParts(choices.length)}</summary><div class="part-choices">${choices}</div></details>`;
}
