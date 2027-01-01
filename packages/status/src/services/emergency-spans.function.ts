import { componentStatusesFromWorst } from '../constants/component-statuses.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { ISiteStatusSpan } from '../interfaces/i-site-status-span.js';

/** A status set by hand, from a moment on. */
export interface IHandStatus {
  /** Since when, in milliseconds since 1970; `-Infinity` for what was there before. */
  sinceMs: number;
  /** The status. */
  status: ComponentStatus;
}

/** What is claimed for a component: by its open events, and by hand. */
export interface IComponentClaims {
  /** What events claimed, and when. */
  events: ReadonlyArray<Omit<IComponentClaim, 'componentId'>>;
  /** What was set by hand, the oldest first. */
  byHand: readonly IHandStatus[];
}

/** Changes what a component showed. */
interface ISpanChange {
  /** What it showed, by the page. */
  spans: readonly ISiteStatusSpan[];
  /** What was claimed for it, as far as the page tells. */
  before: IComponentClaims;
  /** What is claimed now. */
  after: IComponentClaims;
}

/** @returns the worst of some statuses; `undefined` when there is none. */
export function findWorstStatus(
  statuses: ReadonlyArray<ComponentStatus | undefined>,
): ComponentStatus | undefined {
  return componentStatusesFromWorst.find((status) => statuses.includes(status));
}

/** @returns the last status set by hand up to a moment; `undefined` when none is known. */
export function readHandStatus(
  byHand: readonly IHandStatus[],
  atMs: number,
): ComponentStatus | undefined {
  return byHand.findLast(({ sinceMs }) => sinceMs <= atMs)?.status;
}

/**
 * Works out what a component showed when its claims change, from what it showed before (F50, design part 1 §4.3 and §5.4).
 *
 * @remarks
 * The admin does this from every claim there ever was. The page holds only the worst status of each moment, which is enough
 * wherever a claim is added. Where one is taken away, what was under it shows again; if the page never told that, the
 * status by hand stands for it. It can be wrong only for a past time at which that status was another one, and the admin puts
 * it right when it takes the file in. The present status is always right.
 *
 * @param change - the spans, and the claims before and after.
 * @returns the spans, the oldest first. Where no claim changed, they are as they were.
 */
export function rebuildSpans({ after, before, spans }: ISpanChange): ISiteStatusSpan[] {
  const rebuilt: ISiteStatusSpan[] = [];
  const spanStarts = new Set(spans.map(({ startedAtMs }) => startedAtMs));
  let wasChanged = false;
  const moments = listMoments({ after, before, spans });
  moments.forEach((startedAtMs, place) => {
    const shown = readStatus(spans.map(toClaim), startedAtMs);
    const status = resolveShown(shown, before, after, startedAtMs);
    const isChanged = status !== shown;
    const isOwnSpan = spanStarts.has(startedAtMs) && !isChanged && !wasChanged;
    wasChanged = isChanged;
    if (status === undefined) return;
    addSpan(rebuilt, { status, startedAtMs, endedAtMs: moments[place + 1] ?? null }, isOwnSpan);
  });
  return rebuilt;
}

/** Adds a span to those before it, or goes on with the last one when that shows the same. */
function addSpan(rebuilt: ISiteStatusSpan[], span: ISiteStatusSpan, isOwnSpan: boolean): void {
  const last = rebuilt.at(-1);
  const isSame = last?.endedAtMs === span.startedAtMs && last.status === span.status;
  if (isSame && !isOwnSpan) last.endedAtMs = span.endedAtMs;
  else rebuilt.push(span);
}

/** @returns what a component showed at a moment, now that its claims are other ones. */
function resolveShown(
  shown: ComponentStatus | undefined,
  before: IComponentClaims,
  after: IComponentClaims,
  atMs: number,
): ComponentStatus | undefined {
  const [claimedBefore, claimedAfter] = [before, after].map(({ events }) =>
    readStatus(events, atMs),
  );
  const [handBefore, handAfter] = [before, after].map(({ byHand }) => readHandStatus(byHand, atMs));
  if (claimedBefore === claimedAfter && handBefore === handAfter) return shown;
  // Before the component's record, only a claim says anything.
  if (shown === undefined) return claimedAfter;
  const underneath =
    handBefore === handAfter ? guessUnderneath(shown, claimedBefore, handAfter) : handAfter;
  return findWorstStatus([underneath, claimedAfter]) ?? shown;
}

/**
 * Finds what a component showed under the claims of its events.
 *
 * @returns what it showed, when that is worse than all claims: something else made it so, a status by hand of which the page
 *   tells nowhere else. Otherwise the status by hand as far as it is known, unless that is worse than what was shown: then it
 *   was not there yet.
 */
function guessUnderneath(
  shown: ComponentStatus,
  claimed: ComponentStatus | undefined,
  byHand: ComponentStatus | undefined,
): ComponentStatus | undefined {
  if (findWorstStatus([shown, claimed]) !== claimed) return shown;
  return findWorstStatus([shown, byHand]) === shown ? byHand : ComponentStatus.operational;
}

/** @returns the worst status claimed at a moment; `undefined` when none is. */
export function readStatus(
  claims: IComponentClaims['events'],
  atMs: number,
): ComponentStatus | undefined {
  return findWorstStatus(
    claims
      .filter(({ endedAt, startedAt }) => startedAt <= atMs && (endedAt ?? Infinity) > atMs)
      .map(({ status }) => status),
  );
}

/** @returns every moment at which something may change, in order. */
function listMoments({ after, before, spans }: ISpanChange): number[] {
  const claims = [...spans.map(toClaim), ...before.events, ...after.events];
  const moments = [
    ...claims.flatMap(({ endedAt, startedAt }) => [startedAt, endedAt ?? startedAt]),
    ...[...before.byHand, ...after.byHand].map(({ sinceMs }) => sinceMs),
  ];
  return [...new Set(moments)].filter(Number.isFinite).sort((one, other) => one - other);
}

/** @returns a span with the field names of a claim. */
export function toClaim({
  endedAtMs,
  startedAtMs,
  status,
}: ISiteStatusSpan): IComponentClaims['events'][number] {
  return { status, startedAt: startedAtMs, endedAt: endedAtMs };
}
