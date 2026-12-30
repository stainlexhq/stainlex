import type { IStatusFeed } from '@stainlex/monitor';
import type { IClock } from '@stainlex/writer-kit';

import { claimingStates } from '../constants/claiming-states.constant.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type { ICheckRule } from '../interfaces/i-check-rule.js';
import type { IComponentSignal } from '../interfaces/i-component-signal.js';
import type { ISignal } from '../interfaces/i-signal.js';
import type { ISignalRow } from '../interfaces/i-signal-row.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IWatchingCheck } from '../interfaces/i-watching-check.js';
import { CheckVerdictService } from './check-verdict.service.js';
import { readComponentChecks } from './read-component-checks.function.js';
import { SignalStateService } from './signal-state.service.js';

/** The states in which an incident of the signal waits for the checks to pass. */
const openStates = [IncidentState.draft, ...claimingStates];

/** The components of page `?1` that a check watches, or that have a signal from when one did. */
const signalRowsSql = `SELECT component.id AS componentId, component.confirmMs, component.clearMs, signal.state,
    signal.failingSince, signal.passingSince, signal.dismissedSince IS NOT NULL AS isDismissed,
    incident.id IS NOT NULL OR signal.dismissedSince IS NOT NULL AS isIncidentOpen
  FROM component
  LEFT JOIN signal ON signal.componentId = component.id
  LEFT JOIN incident ON incident.id = signal.incidentId
    AND incident.state IN (${openStates.map((state) => `'${state}'`).join(', ')})
  WHERE component.pageId = ?1 AND component.archivedAt IS NULL
    AND (signal.componentId IS NOT NULL OR component.id IN (SELECT componentId FROM componentCheck))
  ORDER BY component.id`;

/**
 * Works out once a minute what the checks say about each component, and keeps it in `signal` (F50, design part 2 §6.4).
 *
 * @remarks
 * It writes a component's state only when it is another one, so a quiet night writes nothing. Two servers that do this at
 * once write the same.
 */
export class ComponentSignalService {
  private readonly checkVerdicts = new CheckVerdictService();

  private readonly signalStates = new SignalStateService();

  /**
   * @param store - reads the components and keeps the states.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly clock: IClock,
  ) {}

  /**
   * Moves the state of every component that is watched.
   *
   * @param pageId - the page.
   * @param feeds - the last feed of each location, quiet ones included.
   * @returns what the checks say about each of them, also where nothing has changed.
   */
  async updateSignals(pageId: string, feeds: readonly IStatusFeed[]): Promise<IComponentSignal[]> {
    const [rows, componentChecks] = await Promise.all([
      this.store.reader.readAll<ISignalRow>({ sql: signalRowsSql, values: [pageId] }),
      readComponentChecks(this.store.reader, pageId),
    ]);
    const nowMs = this.clock.now().getTime();
    const statements: IStatusStatement[] = [];
    const signals = rows.map((row) => {
      const checks = componentChecks.filter(({ componentId }) => componentId === row.componentId);
      const signal = this.resolveSignal(row, checks, feeds, nowMs);
      // What a person waved away is over with the all-clear, and when no check watches the component any more.
      const isDismissalOver = signal.state === SignalState.passing || checks.length === 0;
      if (this.isChanged(row, signal) || (row.isDismissed === 1 && isDismissalOver)) {
        statements.push(this.toUpsert(row.componentId, signal, isDismissalOver));
      }
      return signal;
    });
    if (statements.length > 0) await this.store.outsideWrites.write(statements);
    return signals;
  }

  private resolveSignal(
    row: ISignalRow,
    checks: readonly IWatchingCheck[],
    feeds: readonly IStatusFeed[],
    nowMs: number,
  ): IComponentSignal {
    const { componentId, confirmMs, clearMs, failingSince, passingSince, isIncidentOpen } = row;
    const rule: ICheckRule = { nowMs, confirmMs, clearMs };
    const verdicts = checks.map(({ checkName }) =>
      this.checkVerdicts.judge(checkName, feeds, rule),
    );
    const next = this.signalStates.resolveNext({
      previous: { state: row.state ?? SignalState.unknown, failingSince, passingSince },
      verdicts,
      isIncidentOpen: isIncidentOpen === 1,
      rule,
    });
    const status = this.signalStates.resolveStatus(checks, verdicts);
    return { componentId, ...next, status, verdicts };
  }

  private isChanged(row: ISignalRow, signal: ISignal): boolean {
    return (
      row.state !== signal.state ||
      row.failingSince !== signal.failingSince ||
      row.passingSince !== signal.passingSince
    );
  }

  private toUpsert(
    componentId: string,
    { state, failingSince, passingSince }: ISignal,
    isDismissalOver: boolean,
  ): IStatusStatement {
    return {
      sql: `INSERT INTO signal (componentId, state, failingSince, passingSince) VALUES (?1, ?2, ?3, ?4)
  ON CONFLICT (componentId) DO UPDATE SET
    state = excluded.state, failingSince = excluded.failingSince, passingSince = excluded.passingSince,
    dismissedSince = CASE WHEN ?5 THEN NULL ELSE dismissedSince END`,
      values: [componentId, state, failingSince, passingSince, Number(isDismissalOver)],
    };
  }
}
