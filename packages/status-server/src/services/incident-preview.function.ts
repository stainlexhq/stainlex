import {
  type ComponentStatus,
  type IComponent,
  type IIncident,
  type IIncidentMarkSource,
  IncidentImpact,
  IncidentState,
  type PageState,
  pageWords,
  resolveIncidentState,
  stateByStatus,
} from '@stainlex/status';

import { claimableStatuses } from '../constants/incident-choices.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import type { IIncidentPreview, IPreviewPart } from '../interfaces/i-incident-preview.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { IIncidentValues } from '../interfaces/i-incident-values.js';
import { renderIcon } from './admin-icon.function.js';
import { formatDayAndClock } from './incident-time.function.js';
import { isComponentStatus } from './incident-values.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { renderUpdateText } from './update-text.function.js';

const { preview: words } = incidentWords;

/** @returns a mark with its word (F50, look guide §7). */
export function renderMark(mark: PageState, label: string): SafeHtml {
  return safeHtml`<span class="state state-${mark}">${renderIcon(mark)}${label}</span>`;
}

/** @returns the mark of a state: that of the worst component while the incident is open. */
function chooseMark(state: string, source: IIncidentMarkSource): PageState {
  return state === String(IncidentState.resolved) ? 'ok' : resolveIncidentState(source);
}

/** @returns the components with their names, in the page's order. */
function listParts(
  components: readonly IComponent[],
  statuses: ReadonlyMap<string, string>,
): IPreviewPart[] {
  return components.flatMap(({ id, name }) => {
    const status = statuses.get(id) ?? '';
    return isComponentStatus(status) ? [{ name, status }] : [];
  });
}

/**
 * Says what readers will see of what a form holds now.
 *
 * @param view - the page.
 * @param values - the fields.
 * @param startedAtMs - the typed start, as it was read; `null` when there is none that can be read.
 * @returns the preview, its times in the page's zone.
 */
export function describeValues(
  view: IIncidentScreenView,
  values: IIncidentValues,
  startedAtMs: number | null,
): IIncidentPreview {
  const { dateText, timeText } = values.start;
  const state = values.isOver ? IncidentState.resolved : (values.state as IncidentState);
  const parts = listParts(view.components, values.statuses);
  const typedStart = [dateText, timeText].filter((text) => text !== '').join(', ');
  const toText = (atMs: number): string => formatDayAndClock(atMs, view.nowMs, view.page.timeZone);
  const now = toText(view.nowMs);
  const unread = typedStart === '' ? now : typedStart;
  return {
    mark: chooseMark(state, { components: parts, impact: IncidentImpact.none }),
    stateLabel: incidentWords.states[state] ?? '',
    name: values.name,
    started: startedAtMs === null ? unread : toText(startedAtMs),
    now,
    message: values.message,
    parts,
  };
}

/**
 * Says what readers will see of a draft that is published as it is, or of an incident that a call of the API would make.
 *
 * @param view - the page.
 * @param incident - the draft.
 * @param state - the state it is published in.
 * @returns the preview.
 */
export function describeDraft(
  view: Pick<IIncidentScreenView, 'page' | 'components' | 'nowMs'>,
  incident: IIncident,
  state: IncidentState,
): IIncidentPreview {
  const { components, name, startedAt, impact, impactOverride } = incident;
  const statuses = new Map(
    components.map((one): [string, ComponentStatus] => [one.id, one.status]),
  );
  return {
    mark: chooseMark(state, { components, impact: impactOverride ?? impact }),
    stateLabel: incidentWords.states[state] ?? '',
    name,
    started: formatDayAndClock(startedAt, view.nowMs, view.page.timeZone),
    message: findDraftText(incident),
    parts: listParts(view.components, statuses),
  };
}

/** @returns the text a draft is published with, when its maker writes no other. */
export function findDraftText({ updates }: IIncident): string {
  return updates.findLast(({ body }) => body !== '')?.body ?? '';
}

/** @returns the text of an update as the page draws it, or what stands there while there is none. */
export function renderTextSlot(message: string): SafeHtml {
  const text =
    message.trim() === ''
      ? safeHtml`<p class="placeholder">${words.textPlaceholder}</p>`
      : renderUpdateText(message);
  return safeHtml`<div class="written" data-slot="message" data-empty="${words.textPlaceholder}">${text}</div>`;
}

/** @returns one component of a preview. */
function renderPart({ name, status }: IPreviewPart): SafeHtml {
  return safeHtml`<div class="preview-parts"><b>${name}</b>${renderMark(stateByStatus[status], pageWords.statuses[status].label)}</div>`;
}

/**
 * Draws what readers will see, before it is published.
 *
 * @param preview - what they will see.
 * @returns the block. Each part of it that a form can change has a name, by which the admin's script keeps it in step.
 */
export function renderPreview(preview: IIncidentPreview): SafeHtml {
  const { mark, stateLabel, name, started, now = '', message, parts } = preview;
  const isNamed = name !== '';
  const title = safeHtml`<p class="preview-title${isNamed ? '' : ' placeholder'}" data-slot="name" data-empty="${words.namePlaceholder}">${isNamed ? name : words.namePlaceholder}</p>`;
  return safeHtml`<div data-slot="state" data-over="${incidentWords.states[IncidentState.resolved]}">${renderMark(mark, stateLabel)}</div>${title}<p class="muted" data-slot="started" data-pattern="${words.started('*')}" data-now="${now}">${words.started(started)}</p>${renderTextSlot(message)}<div data-slot="parts"${parts.length === 0 ? safeHtml` hidden` : ''}>${parts.map(renderPart)}</div>`;
}

/** @returns every mark a preview can need, for the admin's script to copy. */
export function renderMarkTemplates(): SafeHtml {
  const marks: readonly PageState[] = [
    'unknown',
    ...claimableStatuses.map((status) => stateByStatus[status]),
  ];
  return safeHtml`${marks.map((mark) => safeHtml`<template data-mark="${mark}">${renderMark(mark, '')}</template>`)}`;
}
