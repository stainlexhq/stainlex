import { describe, expect, it } from 'vitest';

import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { PagerDutyEventAction } from '../enums/pagerduty-event-action.enum.js';
import { PagerDutyEventStatus } from '../enums/pagerduty-event-status.enum.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import { CheckTransitionService } from './check-transition.service.js';

const service = new CheckTransitionService();
const channelName = 'oncall';
const now = new Date('2026-12-18T09:00:00.000Z');

/** One run's PagerDuty decision for check `a`, and the state it leaves. */
interface IIncidentRun {
  action: PagerDutyEventAction | null;
  state: IMonitorState;
}

function result(status: MonitorCheckStatus): IMonitorCheckResult {
  return {
    name: 'a',
    file: 'a.monitor.yml',
    status,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 1,
    steps: [],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

/** Runs check `a` once with the given status, as 1221b's channel will: decide, send, fold the outcome in. */
function runOnce(
  previous: IMonitorState,
  status: MonitorCheckStatus,
  eventStatus = PagerDutyEventStatus.delivered,
): IIncidentRun {
  const checkResult = result(status);
  const action = service.decideIncidentAction(
    checkResult,
    previous.checks.find((check) => check.name === 'a'),
    channelName,
  );
  const next = service.toNextState(previous, [checkResult], now);
  const outcomes =
    action === null ? [] : [{ checkName: 'a', channelName, action, status: eventStatus }];
  return { action, state: service.applyIncidentOutcomes(next, outcomes) };
}

const empty: IMonitorState = { schemaVersion: 1, checks: [] };

describe('CheckTransitionService PagerDuty incidents (F48, M17 task 1221)', () => {
  it('sends one trigger on the first failure and none on the second', () => {
    const first = runOnce(
      runOnce(empty, MonitorCheckStatus.passed).state,
      MonitorCheckStatus.failed,
    );
    expect(first.action).toBe(PagerDutyEventAction.trigger);
    expect(first.state.checks[0]?.openIncidents).toEqual([channelName]);
    const second = runOnce(first.state, MonitorCheckStatus.failed);
    expect(second.action).toBeNull();
    expect(second.state.checks[0]?.openIncidents).toEqual([channelName]);
  });

  it('retries a trigger that was not delivered on the next failing run', () => {
    const undelivered = runOnce(empty, MonitorCheckStatus.failed, PagerDutyEventStatus.retryable);
    expect(undelivered.action).toBe(PagerDutyEventAction.trigger);
    expect(undelivered.state.checks[0]?.openIncidents).toBeUndefined();
    const retried = runOnce(undelivered.state, MonitorCheckStatus.failed);
    expect(retried.action).toBe(PagerDutyEventAction.trigger);
    expect(retried.state.checks[0]?.openIncidents).toEqual([channelName]);
  });

  it('resolves once on recovery', () => {
    const failing = runOnce(empty, MonitorCheckStatus.failed).state;
    const recovered = runOnce(failing, MonitorCheckStatus.passed);
    expect(recovered.action).toBe(PagerDutyEventAction.resolve);
    expect(recovered.state.checks[0]).not.toHaveProperty('openIncidents');
    expect(runOnce(recovered.state, MonitorCheckStatus.passed).action).toBeNull();
  });

  it('keeps an incident open when its resolve was not delivered, and resolves on the next passing run', () => {
    const failing = runOnce(empty, MonitorCheckStatus.failed).state;
    const undelivered = runOnce(failing, MonitorCheckStatus.passed, PagerDutyEventStatus.retryable);
    expect(undelivered.state.checks[0]?.openIncidents).toEqual([channelName]);
    expect(runOnce(undelivered.state, MonitorCheckStatus.passed).action).toBe(
      PagerDutyEventAction.resolve,
    );
  });

  it('closes an incident whose resolve was refused with a 400', () => {
    const failing = runOnce(empty, MonitorCheckStatus.failed).state;
    const refused = runOnce(failing, MonitorCheckStatus.passed, PagerDutyEventStatus.refused);
    expect(refused.action).toBe(PagerDutyEventAction.resolve);
    expect(refused.state.checks[0]).not.toHaveProperty('openIncidents');
    expect(runOnce(refused.state, MonitorCheckStatus.passed).action).toBeNull();
  });

  it('retries a trigger refused with a 400 on each failing run', () => {
    const refused = runOnce(empty, MonitorCheckStatus.failed, PagerDutyEventStatus.refused);
    expect(refused.state.checks[0]).not.toHaveProperty('openIncidents');
    const again = runOnce(refused.state, MonitorCheckStatus.failed, PagerDutyEventStatus.refused);
    expect(again.action).toBe(PagerDutyEventAction.trigger);
    expect(runOnce(again.state, MonitorCheckStatus.failed).state.checks[0]?.openIncidents).toEqual([
      channelName,
    ]);
  });

  it('counts a skipped check as failing', () => {
    expect(runOnce(empty, MonitorCheckStatus.skipped).action).toBe(PagerDutyEventAction.trigger);
  });

  it('keeps other channels open and sorted', () => {
    const state: IMonitorState = {
      schemaVersion: 1,
      checks: [
        {
          name: 'a',
          lastRunAt: now.toISOString(),
          lastStatus: MonitorCheckStatus.failed,
          consecutiveFailures: 1,
          failingSince: now.toISOString(),
          scheduleIntervalMs: null,
          openIncidents: ['zeta'],
        },
      ],
    };
    const next = runOnce(state, MonitorCheckStatus.failed);
    expect(next.action).toBe(PagerDutyEventAction.trigger);
    expect(next.state.checks[0]?.openIncidents).toEqual([channelName, 'zeta']);
  });

  it('leaves the state as before M17 with no PagerDuty channel', () => {
    const next = service.toNextState(empty, [result(MonitorCheckStatus.failed)], now);
    expect(service.applyIncidentOutcomes(next, [])).toEqual(next);
    expect(next.checks[0]).not.toHaveProperty('openIncidents');
  });
  it('drops an incident for a channel no longer routed', () => {
    const entry = (name: string, openIncidents: string[]): IMonitorState['checks'][number] => ({
      name,
      lastRunAt: now.toISOString(),
      lastStatus: MonitorCheckStatus.failed,
      consecutiveFailures: 1,
      failingSince: now.toISOString(),
      scheduleIntervalMs: null,
      openIncidents,
    });
    const state: IMonitorState = {
      schemaVersion: 1,
      checks: [entry('a', ['gone', 'oncall']), entry('b', ['gone']), entry('c', ['gone'])],
    };
    const trimmed = service.dropUnroutedIncidents(
      state,
      new Map([
        ['a', ['oncall']],
        ['b', []],
      ]),
    );
    expect(trimmed.checks[0]?.openIncidents).toEqual(['oncall']);
    expect(trimmed.checks[1]).not.toHaveProperty('openIncidents');
    expect(trimmed.checks[2]?.openIncidents).toEqual(['gone']);
  });
});
