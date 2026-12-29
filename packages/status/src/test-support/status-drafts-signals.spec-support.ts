import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IModelSignal } from './status-drafts-model.spec-support.js';

const minuteMs = 60_000;

/** The states each state can be followed by (F50, appendix 2 §I); one that is there twice comes twice as often. */
const nextStates: ReadonlyMap<string, readonly string[]> = new Map([
  ['passing', ['passing', 'passing', 'passing', 'failing', 'suspect', 'unknown']],
  ['suspect', ['failing', 'passing']],
  ['failing', ['failing', 'failing', 'failing', 'clearing', 'unknown']],
  ['clearing', ['clearing', 'failing', 'passing', 'passing']],
  ['unknown', ['unknown', 'failing', 'clearing', 'passing']],
]);

/** Picks one of several things at random. */
type Pick = <T>(choices: readonly T[]) => T;

/**
 * Moves what the checks say of one component to a state that can follow.
 *
 * @param signal - what they say; it is changed.
 * @param nowMs - now.
 * @param pick - the test's own randomness.
 */
export function moveSignal(signal: IModelSignal, nowMs: number, pick: Pick): void {
  const next = pick(nextStates.get(signal.state) ?? []);
  if (next === 'failing') fail(signal, nowMs, pick);
  else if (next === 'passing') {
    signal.failingSince = null;
    signal.passingSince ??= pick([null, nowMs]);
  } else if (next !== 'clearing') signal.passingSince = null;
  else if (signal.state !== 'clearing') signal.passingSince = nowMs - pick([0, 1]) * minuteMs;
  signal.state = next;
}

function fail(signal: IModelSignal, nowMs: number, pick: Pick): void {
  const isLasting = ['failing', 'clearing'].includes(signal.state);
  const sinceMs = nowMs - pick([2, 3, 8]) * minuteMs;
  signal.failingSince = isLasting ? signal.failingSince : sinceMs;
  signal.passingSince = null;
  signal.status = pick(['major_outage', 'partial_outage', 'degraded_performance']);
}

/** @returns the statement that keeps it, and ends a dismissal with the all-clear, as the server does. */
export function keepModelSignal(
  componentId: string,
  { state, failingSince, passingSince }: IModelSignal,
): IStatusStatement {
  return {
    sql: `INSERT INTO signal (componentId, state, failingSince, passingSince) VALUES (?1, ?2, ?3, ?4)
  ON CONFLICT (componentId) DO UPDATE SET state = excluded.state, failingSince = excluded.failingSince,
    passingSince = excluded.passingSince,
    dismissedSince = CASE WHEN excluded.state = 'passing' THEN NULL ELSE dismissedSince END`,
    values: [componentId, state, failingSince, passingSince],
  };
}
