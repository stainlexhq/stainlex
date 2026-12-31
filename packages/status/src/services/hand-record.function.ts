import { downtimeStatuses } from '../constants/component-statuses.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import { findWorstStatus, readStatus } from './emergency-spans.function.js';

/** A status set by hand, as `componentClaim` has it. */
export interface IHandClaim extends Omit<IComponentClaim, 'componentId'> {
  /** 1 when an import says so, and nobody here. */
  isImported: number;
}

/** What is known of one component after a restore, of the page and of the database. */
interface IRecordSources {
  /** When it was made. */
  createdAtMs: number;
  /** What the public page showed. */
  shown: ReadonlyArray<Omit<IComponentClaim, 'componentId'>>;
  /** What the incidents and downtimes of the public page claim. */
  publicEvents: ReadonlyArray<Omit<IComponentClaim, 'componentId'>>;
  /** What the database has of incidents and downtimes, those of the page taken back. */
  ownEvents: ReadonlyArray<Omit<IComponentClaim, 'componentId'>>;
  /** What the database has as set by hand, the oldest first. */
  byHand: readonly IHandClaim[];
  /** What was set by hand after this is news, which no page has shown yet; `Infinity` when the page is right about everything. */
  newsAfterMs: number;
}

/** What was set by hand, so that the component showed what readers saw. */
interface IHandRecord {
  /** The claims, the oldest first. */
  claims: IHandClaim[];
  /** The first moment at which they are other ones than before; `null` when they are the same. */
  changedFromMs: number | null;
  /** Whether an outage still counts otherwise than readers saw it. */
  isIncomplete: boolean;
}

/** One moment of a component. A status is `undefined` where nothing says one. */
interface IRecordMoment {
  shown: ComponentStatus | undefined;
  publicEvents: ComponentStatus | undefined;
  ownEvents: ComponentStatus | undefined;
  byHand: ComponentStatus | undefined;
  /** 1 when an import said what is set by hand. */
  isImported: number;
  /** Whether it was set by hand after what the page shows. */
  isNews: boolean;
  /** Whether the component was there. */
  isMade: boolean;
}

/**
 * Works out what was set by hand from what the public page showed (F50, design part 3 §16.2).
 *
 * @remarks
 * The page tells the worst status of each moment, and what its events claimed. What no event explains was set by hand. The result is
 * claims and not spans, since the spans are worked out from the claims again and again, and would vanish.
 *
 * Under an event that explains all, what the database has by hand stays, unless readers would then see something worse.
 *
 * @param sources - what the page and the database say of the component.
 * @returns the claims by hand. The last one always stays, as it follows from the component's own status.
 */
export function resolveHandRecord(sources: IRecordSources): IHandRecord {
  const isPageRight = sources.newsAfterMs === Infinity;
  const record: IHandRecord = { claims: [], changedFromMs: null, isIncomplete: false };
  const moments = listMoments(sources);
  moments.forEach((startedAt, place) => {
    const endedAt = moments[place + 1] ?? null;
    const moment = readMoment(sources, startedAt);
    const byHand = endedAt === null ? moment.byHand : resolveHandStatus(moment);
    const isChanged = byHand !== moment.byHand;
    if (isChanged) record.changedFromMs ??= startedAt;
    record.isIncomplete ||= isOutageUneven({ ...moment, byHand }, isPageRight);
    if (byHand === undefined) return;
    const isImported = isChanged ? 0 : moment.isImported;
    addClaim(record.claims, { status: byHand, startedAt, endedAt, isImported });
  });
  return record;
}

/** @returns what the page and the database say of a moment. */
function readMoment(
  { byHand, createdAtMs, newsAfterMs, ownEvents, publicEvents, shown }: IRecordSources,
  atMs: number,
): IRecordMoment {
  const present = byHand.find((claim) => isHeldAt(claim, atMs));
  return {
    shown: readStatus(shown, atMs),
    publicEvents: readStatus(publicEvents, atMs),
    ownEvents: readStatus(ownEvents, atMs),
    byHand: present?.status,
    isImported: present?.isImported ?? 0,
    isNews: present !== undefined && present.startedAt > newsAfterMs,
    isMade: atMs >= createdAtMs,
  };
}

/** @returns what was set by hand at a moment; `undefined` when nobody knows, as before the component was made. */
function resolveHandStatus({
  byHand,
  isMade,
  isNews,
  ownEvents,
  publicEvents,
  shown,
}: IRecordMoment): ComponentStatus | undefined {
  if (shown === undefined || isNews) return byHand;
  const isExplained = shown === publicEvents || shown === ownEvents;
  if (!isExplained) return shown;
  if (byHand === undefined) return isMade ? ComponentStatus.operational : undefined;
  return findWorstStatus([byHand, shown]) === shown ? byHand : ComponentStatus.operational;
}

/**
 * @returns whether the record of a moment has another outage than readers saw. When the database has news, only an outage that it
 *   lacks counts, and that none of the page's events explains: they may have been changed or deleted here since.
 */
function isOutageUneven(
  { byHand, ownEvents, publicEvents, shown }: IRecordMoment,
  isPageRight: boolean,
): boolean {
  const recorded = findWorstStatus([byHand, ownEvents]);
  if (shown === undefined || recorded === shown) return false;
  const isOutage = [shown, recorded].some(
    (status) => status !== undefined && downtimeStatuses.includes(status),
  );
  const isLacking = shown !== publicEvents && findWorstStatus([shown, recorded]) === shown;
  return isOutage && (isPageRight || isLacking);
}

/** Adds a claim to those before it, or goes on with the last one when that says the same. */
function addClaim(claims: IHandClaim[], claim: IHandClaim): void {
  const last = claims.at(-1);
  const isSame =
    last?.endedAt === claim.startedAt &&
    last.status === claim.status &&
    last.isImported === claim.isImported;
  if (isSame) last.endedAt = claim.endedAt;
  else claims.push(claim);
}

/** @returns whether a claim holds at a moment. */
function isHeldAt({ endedAt, startedAt }: IHandClaim, atMs: number): boolean {
  return startedAt <= atMs && (endedAt ?? Infinity) > atMs;
}

/** @returns every moment at which something may change, in order. */
function listMoments({
  byHand,
  createdAtMs,
  ownEvents,
  publicEvents,
  shown,
}: IRecordSources): number[] {
  const claims = [...shown, ...byHand, ...ownEvents, ...publicEvents];
  const moments = claims.flatMap(({ endedAt, startedAt }) => [startedAt, endedAt ?? startedAt]);
  return [...new Set([createdAtMs, ...moments])].sort((one, other) => one - other);
}
