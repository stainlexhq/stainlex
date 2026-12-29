import { describe, expect, it } from 'vitest';

import { slackNotRunColor } from '../constants/slack-message.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IMailSendOutcome } from '../interfaces/i-mail-send-outcome.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { ISlackRunLinks } from '../interfaces/i-slack-run-links.js';
import { FakeClock } from '../test-support/fake-time.spec-support.js';
import { CheckTransitionService } from './check-transition.service.js';
import { EmailAlertChannel } from './email.alert-channel.js';
import { HtmlRunReportService } from './html-run-report.service.js';
import { JunitReportService } from './junit-report.service.js';
import { MonitorExplainService } from './monitor-explain.service.js';
import { OutageLogService } from './outage-log.service.js';
import { RunHistoryService } from './run-history.service.js';
import { RunHistorySummaryService } from './run-history-summary.service.js';
import { summariseRunOnce } from './run-once-summary.function.js';
import { RunReportService } from './run-report.service.js';
import { SlackMessageService } from './slack-message.service.js';
import { WebhookAlertChannel } from './webhook.alert-channel.js';

const startedAt = new Date('2026-12-29T10:00:00.000Z');
const links: ISlackRunLinks = {
  viewRunUrl: null,
  editCheckBaseUrl: null,
  editCheckPaths: new Map(),
  reportPath: null,
  runnerLabel: 'AWS Lambda',
  environmentName: null,
  redactionSet: { secrets: [] },
};

/** Check `a`, of one step, ending as `status`. */
function resultOf(
  status: MonitorCheckStatus,
  stepStatus: MonitorStepStatus = MonitorStepStatus.notRun,
): IMonitorCheckResult {
  return {
    name: 'a',
    file: 'a.monitor.yml',
    status,
    attempts: status === MonitorCheckStatus.notRun ? 0 : 1,
    maxAttempts: 1,
    durationMs: 0,
    steps: [
      {
        index: 1,
        label: 'GET /a',
        status: stepStatus,
        failure: null,
        request: null,
        response: null,
        assertions: [],
        extracted: [],
        logLines: [],
        scriptsRun: 0,
        scriptsPassed: 0,
      },
    ],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

const notRun = resultOf(MonitorCheckStatus.notRun);
const report = {
  ...new RunReportService().buildReport({
    runId: 'run1',
    label: 'monitor',
    startedAt,
    finishedAt: startedAt,
    results: [notRun],
    notifications: [],
    diagnostics: [],
  }),
};

/** The history record of the run, at `at`, with the check ending as given. */
function recordOf(at: string, check: IMonitorCheckResult): IRunHistoryRecord {
  return new RunHistoryService().mapToRecord(
    {
      report: { ...report, startedAt: at, finishedAt: at, checks: [check] },
      runId: at,
      location: 'default',
      deliveries: [],
      heartbeat: null,
      lastClaimSeqs: new Map(),
    },
    links.redactionSet,
  );
}

describe('a check the run did not reach (F50 task 1704)', () => {
  it('neither fails the run nor counts as a failure in its totals', () => {
    expect(report.isFailing).toBe(false);
    expect(summariseRunOnce(report)).toMatchObject({ checks: 1, failed: 0, notRun: 1 });
    expect(new RunReportService().p95Ms([notRun])).toBeNull();
    expect(new MonitorExplainService().explain(report).checks).toEqual([]);
  });

  it('neither opens, ends nor lengthens an outage, and the next real run still counts what was missed', () => {
    const transitions = new CheckTransitionService();
    const failing: IMonitorState = {
      schemaVersion: 1,
      checks: [
        {
          name: 'a',
          lastRunAt: '2026-12-29T09:00:00.000Z',
          lastStatus: MonitorCheckStatus.failed,
          consecutiveFailures: 2,
          failingSince: '2026-12-29T08:50:00.000Z',
          scheduleIntervalMs: 600_000,
          outages: [
            {
              startedAt: '2026-12-29T08:50:00.000Z',
              endedAt: null,
              failedRuns: 2,
              isSlowOnly: false,
            },
          ],
        },
      ],
    };
    const intervals = [{ checkName: 'a', intervalMs: 600_000 }];
    for (const previous of [failing, { schemaVersion: 1 as const, checks: [] }]) {
      const input = {
        previous,
        results: [notRun],
        now: startedAt,
        runnerIntervalMs: null,
        intervals,
      };
      const changes = transitions.computeTransitions(input);
      const next = transitions.toNextState(previous, [notRun], startedAt, intervals);
      expect(changes).toEqual([]);
      expect(new OutageLogService().recordOutages(next, input, changes)).toEqual(previous);
    }
    const [recovery] = transitions.computeTransitions({
      previous: failing,
      results: [resultOf(MonitorCheckStatus.passed)],
      now: startedAt,
      runnerIntervalMs: null,
      intervals,
    });
    expect(recovery).toMatchObject({ isRecovered: true, failedRuns: 2, missedRuns: 5 });
  });

  it('sends no Slack card for failures only, and a grey Not run card for every-run', () => {
    const render = (mode: MonitorNotifyMode): ReturnType<SlackMessageService['render']> =>
      new SlackMessageService().render(
        report,
        [],
        [{ webhookReference: '{{env.HOOK}}', checkNames: ['a'], notifyModes: [mode] }],
        links,
      );
    expect(render(MonitorNotifyMode.failures)).toEqual([]);
    const [card] = render(MonitorNotifyMode.everyRun)[0]?.body.attachments ?? [];
    expect(card?.color).toBe(slackNotRunColor);
    expect(card?.fields?.[0]).toMatchObject({ title: 'Status', value: 'Not run' });
    expect(card?.text).toBeUndefined();
  });

  it('plans no webhook event for its check', () => {
    const channel = new WebhookAlertChannel(
      'audit',
      { url: '{{env.AUDIT_URL}}', secret: '{{env.AUDIT_SECRET}}' },
      { send: (): Promise<never> => Promise.reject(new Error('nothing is sent')) },
      new FakeClock(),
    );
    const events = channel.planEvents({
      report,
      transitions: [],
      checkNames: ['a'],
      notifyModes: [MonitorNotifyMode.failures],
      links,
      previous: { schemaVersion: 1, checks: [] },
      environment: {},
    });
    expect(events).toEqual([]);
  });

  it('is a skipped case in JUnit and Not run in the HTML report', () => {
    const xml = new JunitReportService().toJunit(report);
    expect(xml).toContain('failures="0" skipped="1"');
    expect(xml).toContain('<skipped/>');
    const html = [...new HtmlRunReportService().render(report, [], links)].join('');
    expect(html).toContain('0 passed, 0 failed, 0 skipped, 1 not run of 1');
    expect(html).toContain('Not run');
  });

  it('heads the run incomplete, with how many, in HTML, Slack and email, and failed once a check failed', async () => {
    const passed = { ...resultOf(MonitorCheckStatus.passed, MonitorStepStatus.passed), name: 'b' };
    const failed = { ...resultOf(MonitorCheckStatus.failed, MonitorStepStatus.failed), name: 'b' };
    const headingsOf = async (
      checks: IMonitorCheckResult[],
      isFailing: boolean,
    ): Promise<string[]> => {
      const run = { ...report, checks, isFailing };
      const html = [...new HtmlRunReportService().render(run, [], links)].join('');
      const notifyModes = checks.map(() => MonitorNotifyMode.everyRun);
      const checkNames = checks.map(({ name }) => name);
      const route = { webhookReference: '{{env.HOOK}}', checkNames, notifyModes };
      const sent: string[] = [];
      const email = new EmailAlertChannel(
        { smtp: '{{env.SMTP_URL}}', from: 'monitor@example.com', to: ['oncall@example.com'] },
        () => ({
          send: (message): Promise<IMailSendOutcome> => {
            sent.push(message.subject);
            return Promise.resolve({
              isDelivered: true,
              replyCode: null,
              isPermanent: false,
              reason: null,
            });
          },
        }),
      );
      const [event] = email.planEvents({
        report: run,
        transitions: [],
        checkNames,
        notifyModes,
        links,
        previous: { schemaVersion: 1, checks: [] },
        environment: { SMTP_URL: 'smtp://relay.example.com:587' },
      });
      if (event !== undefined) {
        await email.deliver(event);
      }
      const [message] = new SlackMessageService().render(run, [], [route], links);
      return [
        /<h1.*<\/h1>/u.exec(html)?.[0] ?? '',
        message?.body.text.split('\n')[0] ?? '',
        ...sent,
      ];
    };

    expect(await headingsOf([notRun, passed], false)).toEqual([
      '<h1>Run incomplete</h1>',
      'Monitor run incomplete. 1 of 2 checks not run.',
      'Monitor run incomplete. 1 of 2 checks not run.',
    ]);
    expect(await headingsOf([notRun, failed], true)).toEqual([
      '<h1 class="failing">Run failed</h1>',
      'Monitor run failed. 1 of 2 checks not run.',
      'Monitor run failed. 1 of 2 checks not run.',
    ]);
    expect(await headingsOf([passed], false)).toEqual([
      '<h1>Run passed</h1>',
      'Monitor run completed.',
      'Monitor run completed.',
    ]);
  });

  it('is stored in the run record and leaves the newest results and the uptime as they were', () => {
    const summaries = new RunHistorySummaryService();
    const failed = resultOf(MonitorCheckStatus.failed, MonitorStepStatus.failed);
    const before = summaries.foldRecordIntoSummary(
      null,
      recordOf('2026-12-29T09:50:00.000Z', failed),
      30,
    );
    const record = recordOf('2026-12-29T10:00:00.000Z', notRun);
    expect(record.checks[0]).toMatchObject({ status: MonitorCheckStatus.notRun, failure: null });
    expect(summaries.foldRecordIntoSummary(before, record, 30).checks).toEqual(before.checks);
  });
});
