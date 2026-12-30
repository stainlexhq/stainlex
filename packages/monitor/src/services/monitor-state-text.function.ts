import type { IDocumentValidator } from '../interfaces/i-document-validator.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IMonitorStateRead } from '../interfaces/i-monitor-state-read.js';

/** The empty state: what a missing or unreadable state reads as. */
export const emptyMonitorState = (): IMonitorState => ({ schemaVersion: 1, checks: [] });

function orderCheckKeys(check: IMonitorCheckState): IMonitorCheckState {
  const ordered: IMonitorCheckState = {
    name: check.name,
    lastRunAt: check.lastRunAt,
    lastStatus: check.lastStatus,
    consecutiveFailures: check.consecutiveFailures,
    failingSince: check.failingSince,
    scheduleIntervalMs: check.scheduleIntervalMs,
  };
  if (check.openIncidents !== undefined) {
    ordered.openIncidents = check.openIncidents;
  }
  if (check.lastClaimSeq !== undefined) {
    ordered.lastClaimSeq = check.lastClaimSeq;
  }
  if (check.outages !== undefined) {
    ordered.outages = check.outages.map(({ startedAt, endedAt, failedRuns, isSlowOnly }) => ({
      startedAt,
      endedAt,
      failedRuns,
      isSlowOnly,
    }));
  }
  if (check.lastTold !== undefined) {
    const { lastRunAt, consecutiveFailures, failingSince } = check.lastTold;
    ordered.lastTold = { lastRunAt, consecutiveFailures, failingSince };
  }
  return ordered;
}

/**
 * Writes the state as the bytes every store keeps (F48, design §7, appendix C.1): LF, two-space indent, checks
 * sorted by name and each check's keys in a fixed order, so the file, S3 and D1 stores hold identical text.
 *
 * @param state - the state to keep.
 * @returns the JSON text, ending in one line feed.
 */
export function toMonitorStateText(state: IMonitorState): string {
  const ordered: IMonitorState = {
    schemaVersion: 1,
    checks: state.checks
      .map(orderCheckKeys)
      .sort((left, right) => (left.name < right.name ? -1 : 1)),
    ...(state.unfinishedRunId === undefined ? {} : { unfinishedRunId: state.unfinishedRunId }),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/**
 * Reads the text of a stored state: parses it and checks it against the state's validator.
 *
 * @param text - the stored text.
 * @param validate - the state's validator, from `ISchemaValidatorSource.state()`.
 * @returns the state with no problem, or the empty state with the problem; the problem names the cause, never the
 *   content. The revision is always `null`: the caller sets it when its store has one.
 */
export function parseMonitorStateText(
  text: string,
  validate: IDocumentValidator<IMonitorState>,
): IMonitorStateRead {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    // The engine's message quotes part of the text, and a stored object's text never goes in a problem.
    return { state: emptyMonitorState(), problem: 'it is not valid JSON', revision: null };
  }
  if (validate(document)) {
    return { state: document, problem: null, revision: null };
  }
  const faults = (validate.errors ?? [])
    .map(
      (fault) =>
        `${fault.instancePath === '' ? 'the state' : fault.instancePath} ${fault.message ?? 'is invalid'}`,
    )
    .join('; ');
  return {
    state: emptyMonitorState(),
    problem: `it does not match the state format: ${faults}`,
    revision: null,
  };
}
