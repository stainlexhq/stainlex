import {
  type ILinkedPage,
  type ILinkedPageShown,
  LinkedPageState,
  LinkedPageStateService,
  type PageState,
  toLinkedPageAddress,
} from '@stainlex/status';

import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import type { IFoundFieldNames } from '../interfaces/i-found-linked-page.js';
import type { ILinkedPageScreenView } from '../interfaces/i-linked-page-screen.js';
import { renderMark } from './incident-preview.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** Where the list is. */
export const linkedPageListPath = '/status-hub';

/** The id of the list of groups that a field offers to choose from. */
export const groupSuggestionsId = 'groups';

/** The mark of each state (F50, hub design H4.3). */
const marks: Readonly<Record<LinkedPageState, PageState>> = {
  [LinkedPageState.operational]: 'ok',
  [LinkedPageState.openIncident]: 'degraded',
  [LinkedPageState.degraded]: 'degraded',
  [LinkedPageState.partialOutage]: 'partial',
  [LinkedPageState.majorOutage]: 'major',
  [LinkedPageState.underMaintenance]: 'maintenance',
  [LinkedPageState.unknown]: 'unknown',
};

/** @returns the address of the screen of one line. */
export function toLinkedPagePath({ id }: Pick<ILinkedPage, 'id'>): string {
  return `${linkedPageListPath}/${id}`;
}

/** @returns the address as a line has it; `null` when it is none. */
export function tryLinkedAddress(typed: string): string | null {
  try {
    return toLinkedPageAddress(typed);
  } catch {
    return null;
  }
}

/**
 * Draws the names of the groups there are, for a field whose `suggestionsId` is {@link groupSuggestionsId}.
 *
 * @param view - the list.
 * @returns the names. Any other can be typed.
 */
export function renderGroupSuggestions({ lines }: ILinkedPageScreenView): SafeHtml {
  const names = new Set(lines.flatMap(({ groupName }) => groupName ?? []));
  return safeHtml`<datalist id="${groupSuggestionsId}">${[...names].map((name) => safeHtml`<option value="${name}">`)}</datalist>`;
}

/** @returns the host of an address: what a person reads of it. */
export function toHost(url: string): string {
  return url.replace(/^https:\/\//, '');
}

/**
 * Names the fields of one address that was found. They carry the address itself: a refused line has no fields, so a count of
 * the lines would give the fields of one page to another.
 *
 * @param typedUrl - the address, as the form sends it.
 * @returns the names.
 */
export function toFoundFieldNames(typedUrl: string): IFoundFieldNames {
  return { name: `name-${typedUrl}`, group: `group-${typedUrl}`, link: `link-${typedUrl}` };
}

/** @returns a state as its mark and its word. */
export function renderLinkedState(state: LinkedPageState): SafeHtml {
  return renderMark(marks[state], linkedPageWords.states[state]);
}

/** @returns the state of a line; for a link without one, that it is only a link. */
export function renderShownState({ state }: ILinkedPageShown): SafeHtml {
  return state === null
    ? safeHtml`<span class="small muted">${linkedPageWords.list.linkOnly}</span>`
    : renderLinkedState(state);
}

/** @returns what the page shows of a line now. */
export function resolveShown(
  { nowMs, reads }: ILinkedPageScreenView,
  { id, isRead }: ILinkedPage,
): ILinkedPageShown {
  const states = new LinkedPageStateService({ now: (): Date => new Date(nowMs) });
  return states.resolve(isRead, reads.get(id));
}

/**
 * Says what the team should know of a line beside its state.
 *
 * @param view - the list, and in whose time.
 * @param line - the line.
 * @returns since when it has trouble or gives no state, and why; empty for one that is well, or is only a link.
 */
export function describeNews(view: ILinkedPageScreenView, line: ILinkedPage): string {
  const { sinceMs, state } = resolveShown(view, line);
  if (state === null || state === LinkedPageState.operational) return '';
  const time = sinceMs === null ? null : formatClockBeside(sinceMs, view.nowMs, view.zone.zoneId);
  if (state === LinkedPageState.unknown) return describeSilence(view, line, time);
  return time === null ? '' : linkedPageWords.list.since(time);
}

/** @returns since when a line has given no state, and why. */
function describeSilence(
  { reads }: ILinkedPageScreenView,
  { id }: ILinkedPage,
  time: string | null,
): string {
  const read = reads.get(id);
  if (read === undefined) return linkedPageWords.list.notReadYet;
  const silence = time === null ? linkedPageWords.neverRead : linkedPageWords.silentSince(time);
  return `${silence} ${read.problem ?? ''}`.trim();
}
