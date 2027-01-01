import { linkedPageLimits } from '../constants/linked-page-limits.constant.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import { LinkedReadFailure } from '../enums/linked-read-failure.enum.js';
import type { IForeignFields } from '../interfaces/i-foreign-fields.js';
import type { ILinkedSummary } from '../interfaces/i-linked-summary.js';

/** The states that stand for trouble, worst first: the order of the table in H4.3, ending with the two that are well. */
const worstFirst: readonly LinkedPageState[] = [
  ...[LinkedPageState.majorOutage, LinkedPageState.partialOutage, LinkedPageState.degraded],
  ...[LinkedPageState.openIncident, LinkedPageState.underMaintenance, LinkedPageState.operational],
];

/** What `status.indicator` and the `impact` of an incident both say of trouble, by their word (raw 15 §9.2). */
const stateByLevel: ReadonlyMap<string, LinkedPageState> = new Map([
  ['critical', LinkedPageState.majorOutage],
  ['major', LinkedPageState.partialOutage],
  ['minor', LinkedPageState.degraded],
]);

/**
 * What `status.indicator` says, by its word. Statuspage, and a page of ours since 2026-12-30, says `maintenance` (raw 18 §2). An
 * incident of that impact is still an open incident.
 */
const stateByIndicator: ReadonlyMap<string, LinkedPageState> = new Map([
  ...stateByLevel,
  ['maintenance', LinkedPageState.underMaintenance],
  ['none', LinkedPageState.operational],
]);

/** The states of an incident that is over. */
const closedIncidentStates: ReadonlySet<string> = new Set(['resolved', 'postmortem']);

/** The states of a planned maintenance that is running. */
const runningMaintenanceStates: ReadonlySet<string> = new Set(['in_progress', 'verifying']);

/** @returns whether a parsed JSON value is an object that is not a list. */
function isFieldsObject(value: unknown): value is IForeignFields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** @returns a JSON object as it is, never a copy, since a hostile one can have a hundred thousand fields; none for anything else. */
function toFields(value: unknown): IForeignFields {
  return isFieldsObject(value) ? value : {};
}

/** @returns the objects of a JSON list that was found to hold nothing else; none for one that is missing. */
function toObjects(value: unknown): IForeignFields[] {
  return Array.isArray(value) ? value.filter(isFieldsObject) : [];
}

/** The lists of an answer that are looked at. */
const lookedAtLists = [
  'incidents',
  'scheduled_maintenances',
  'components',
  'linked_pages',
] as const;

/** @returns whether a list that is there is very long, or something else than a list of objects; a missing one is excused. */
function isListOdd(list: unknown): boolean {
  return (
    list !== undefined &&
    list !== null &&
    !(
      Array.isArray(list) &&
      list.length <= linkedPageLimits.maximumForeignEntries &&
      list.every(isFieldsObject)
    )
  );
}

/** @returns whether any of the lists that are looked at is odd. */
function hasOddList(answer: IForeignFields): boolean {
  return lookedAtLists.some((name) => isListOdd(answer[name]));
}

/** @returns the state the page's own `status.indicator` says, or why it says none. */
function readIndicator(answer: IForeignFields): ILinkedSummary {
  const { indicator } = toFields(answer.status);
  if (typeof indicator !== 'string') {
    return { state: null, failure: LinkedReadFailure.indicatorMissing };
  }
  const state = stateByIndicator.get(indicator);
  return state === undefined
    ? { state: null, failure: LinkedReadFailure.indicatorUnknown }
    : { state, failure: null };
}

/** @returns the states of the incidents that are open, and of the maintenance that runs. */
function readTroubleStates(answer: IForeignFields): LinkedPageState[] {
  const incidents = toObjects(answer.incidents).filter(
    ({ status }) => typeof status !== 'string' || !closedIncidentStates.has(status),
  );
  const states = incidents.map(
    ({ impact }) =>
      (typeof impact === 'string' ? stateByLevel.get(impact) : undefined) ??
      LinkedPageState.openIncident,
  );
  const isMaintenanceRunning = toObjects(answer.scheduled_maintenances).some(
    ({ status }) => typeof status === 'string' && runningMaintenanceStates.has(status),
  );
  return isMaintenanceRunning ? [...states, LinkedPageState.underMaintenance] : states;
}

/** @returns whether the page lists others and has no components: a hub, which says nothing of its own. */
function isHub(answer: IForeignFields): boolean {
  return toObjects(answer.linked_pages).length > 0 && toObjects(answer.components).length === 0;
}

/** @returns whether a `live.json` is not from the last ten minutes, or cannot be read. */
function isLiveFileOld(liveText: string, nowMs: number): boolean {
  try {
    const { checkedAt } = toFields(JSON.parse(liveText));
    const checkedAtMs = typeof checkedAt === 'string' ? Date.parse(checkedAt) : Number.NaN;
    const age = nowMs - checkedAtMs;
    return (
      Number.isNaN(age) ||
      age > linkedPageLimits.liveFileOldAfterMs ||
      age < -linkedPageLimits.clockAheadToleranceMs
    );
  } catch {
    return true;
  }
}

/** @returns the answer's fields; `null` when it is not JSON, or JSON that is not an object. */
function parseAnswer(answerText: string): IForeignFields | null {
  try {
    const parsed: unknown = JSON.parse(answerText);
    return isFieldsObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** @returns whether a green state of a stainlex page cannot be trusted, since its `live.json` is old. */
function isGreenButStale(state: LinkedPageState, liveText: string | null, nowMs: number): boolean {
  const isWell =
    state === LinkedPageState.operational || state === LinkedPageState.underMaintenance;
  return isWell && liveText !== null && isLiveFileOld(liveText, nowMs);
}

/**
 * Reads what another status page says about itself from the file `/api/v2/summary.json` or `status.json` (F50, hub design
 * H4.3 and H4.4).
 *
 * @remarks
 * Only `status.indicator`, the `impact` and `status` of each incident and the `status` of each maintenance are looked at; the
 * worst line that holds counts. Whatever else the answer holds, and whatever it holds oddly, is ignored, and the result has
 * no word of it. A missing list is an empty one, as incident.io leaves it out. It never throws.
 *
 * @param answerText - the body of the answer.
 * @param liveText - the body of the page's `live.json` when it is a stainlex page that has one; else `null`.
 * @param nowMs - the present time, in milliseconds since 1970, for the age of `live.json`.
 * @returns the state, or why the answer is none. A stainlex page that is well but whose `live.json` is old is none: its files
 *   stay green when its admin has died. Trouble stays trouble, since somebody may have written it by hand.
 */
export function readLinkedSummary(
  answerText: string,
  liveText: string | null,
  nowMs: number,
): ILinkedSummary {
  const answer = parseAnswer(answerText);
  if (answer === null) return { state: null, failure: LinkedReadFailure.notJson };
  if (hasOddList(answer)) return { state: null, failure: LinkedReadFailure.listUnreadable };
  if (isHub(answer)) return { state: null, failure: LinkedReadFailure.isHub };
  const indicator = readIndicator(answer);
  if (indicator.state === null) return indicator;
  const states = [indicator.state, ...readTroubleStates(answer)];
  const worst = worstFirst.find((state) => states.includes(state)) ?? indicator.state;
  return isGreenButStale(worst, liveText, nowMs)
    ? { state: null, failure: LinkedReadFailure.liveFileOld }
    : { state: worst, failure: null };
}
