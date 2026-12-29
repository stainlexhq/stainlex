import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IMonitorAssertionResult } from '../interfaces/i-monitor-assertion-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import type { ISlackRoute } from '../interfaces/i-slack-route.js';
import type { ISlackRunLinks } from '../interfaces/i-slack-run-links.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { SlackMessageService } from './slack-message.service.js';

const service = new SlackMessageService();
const webhookReference = '{{env.SLACK_WEBHOOK}}';
const webhookUrl = 'https://hooks.example.test/services/T000/B000/sk_live_SENTINEL_1';

const links: ISlackRunLinks = {
  viewRunUrl: 'https://ci.example.test/acme/widgets/actions/runs/42',
  editCheckBaseUrl: 'https://git.example.test/acme/widgets/blob/main',
  editCheckPaths: new Map([['monitors/alpha.monitor.yml', 'monitors/alpha.monitor.yml']]),
  reportPath: null,
  runnerLabel: 'GitHub Actions',
  environmentName: 'staging',
  redactionSet: { secrets: [] },
};

function passedAssertion(description: string): IMonitorAssertionResult {
  return { description, status: MonitorStepStatus.passed, expected: 'equals 200', actual: '200' };
}

function passedStep(
  index: number,
  timeMs: number,
  assertions: IMonitorAssertionResult[],
): IMonitorStepResult {
  return {
    index,
    label: `GET /widgets/${index}`,
    status: MonitorStepStatus.passed,
    failure: null,
    request: {
      method: 'GET',
      url: `https://api.example.test/widgets/${index}`,
    },
    response: { status: 200, timeMs, sizeBytes: 10, excerpt: '{}' },
    assertions,
    extracted: [],
    logLines: [],
    scriptsRun: 0,
    scriptsPassed: 0,
  };
}

function checkOf(
  name: string,
  status: MonitorCheckStatus,
  steps: IMonitorStepResult[],
): IMonitorCheckResult {
  return {
    name,
    file: `monitors/${name}.monitor.yml`,
    status,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 30,
    steps,
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

function passedCheck(name: string): IMonitorCheckResult {
  return checkOf(name, MonitorCheckStatus.passed, [
    passedStep(1, 120, [passedAssertion('status'), passedAssertion('matchesSchema')]),
    passedStep(2, 80, [passedAssertion('status')]),
  ]);
}

function failedCheck(name: string, excerpt = '{"error":"boom"}'): IMonitorCheckResult {
  const failedStep: IMonitorStepResult = {
    ...passedStep(2, 45, []),
    label: 'Create widget',
    status: MonitorStepStatus.failed,
    response: { status: 500, timeMs: 45, sizeBytes: 16, excerpt },
    assertions: [
      {
        description: 'status',
        status: MonitorStepStatus.failed,
        expected: 'equals 201',
        actual: '500',
      },
      {
        description: 'matchesSchema',
        status: MonitorStepStatus.failed,
        expected: 'matchesSchema',
        actual: 'at /owner/id: expected string, got 42',
      },
    ],
  };
  const notRun: IMonitorStepResult = {
    ...passedStep(3, 0, []),
    status: MonitorStepStatus.notRun,
    request: null,
    response: null,
  };
  return {
    ...checkOf(name, MonitorCheckStatus.failed, [
      passedStep(1, 120, [passedAssertion('status')]),
      failedStep,
      notRun,
    ]),
    attempts: 2,
    maxAttempts: 3,
  };
}

function reportOf(
  checks: IMonitorCheckResult[],
  diagnostics: IDiagnostic[] = [],
): IMonitorRunReport {
  return {
    schemaVersion: 1,
    label: 'nightly',
    startedAt: '2026-12-11T10:00:00.000Z',
    finishedAt: '2026-12-11T10:00:05.000Z',
    isFailing: checks.some((check) => check.status !== MonitorCheckStatus.passed),
    checks,
    notifications: [],
    diagnostics,
  };
}

function routeOf(names: string[], mode: MonitorNotifyMode): ISlackRoute {
  return { webhookReference, checkNames: names, notifyModes: names.map(() => mode) };
}

function transitionOf(overrides: Partial<ICheckTransition>): ICheckTransition {
  return {
    checkName: 'alpha',
    isRecovered: false,
    isNewlyFailing: false,
    failedRuns: 0,
    failingSince: null,
    missedRuns: 0,
    lastRunAt: null,
    gapMs: null,
    intervalMs: null,
    ...overrides,
  };
}

describe('SlackMessageService (F48, task 939)', () => {
  it('renders a passed card in green', () => {
    const [message] = service.render(
      reportOf([passedCheck('alpha')]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.everyRun)],
      links,
    );
    expect(message?.webhookReference).toBe(webhookReference);
    expect(message?.body.text).toBe(
      'Monitor run completed. <https://ci.example.test/acme/widgets/actions/runs/42|View full run> · <https://git.example.test/acme/widgets/blob/main/monitors/alpha.monitor.yml|Edit check>',
    );
    expect(message?.body.attachments).toEqual([
      {
        color: '#2EB67D',
        title: 'nightly: alpha',
        fields: [
          { title: 'Status', value: 'Passed', short: true },
          { title: 'Requests executed', value: '2', short: true },
          { title: 'Environment', value: 'staging', short: true },
          { title: 'Assertions passed', value: '3 of 3', short: true },
          { title: 'Runner', value: 'GitHub Actions', short: true },
          { title: 'Scripts passed', value: '0 of 0', short: true },
          { title: 'Total response time (ms)', value: '200', short: true },
          { title: 'Schema checks', value: '1 of 1', short: true },
        ],
      },
    ]);
  });

  it('renders a passed card after a retry in green', () => {
    const retried = { ...passedCheck('alpha'), attempts: 2, maxAttempts: 3 };
    const [message] = service.render(
      reportOf([retried]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.everyRun)],
      links,
    );
    expect(message?.body.attachments[0]?.color).toBe('#2EB67D');
    expect(message?.body.attachments[0]?.fields?.[0]?.value).toBe('Passed');
  });

  it('renders a failed card in red with the failure detail', () => {
    const [message] = service.render(
      reportOf([failedCheck('alpha')]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.failures)],
      links,
    );
    const card = message?.body.attachments[0];
    expect(card?.color).toBe('#D93F0B');
    expect(card?.mrkdwn_in).toEqual(['text']);
    expect(card?.fields?.map((field) => field.value)).toEqual([
      'Failed',
      '2',
      'staging',
      '1 of 3',
      'GitHub Actions',
      '0 of 0',
      '165',
      '0 of 1',
    ]);
    expect(card?.text).toBe(
      [
        '*alpha* failed at step 2 of 3: Create widget (attempt 2 of 3)',
        '• `status`: expected `equals 201`, got `500`',
        '• `matchesSchema`: at /owner/id: expected string, got 42',
        '• Response: 500 in 45 ms',
        '```',
        '{"error":"boom"}',
        '```',
      ].join('\n'),
    );
  });

  it('renders a step that failed before a response as one failure line', () => {
    const check = failedCheck('alpha');
    const step = check.steps[1];
    if (step === undefined) {
      throw new Error('fixture has no second step');
    }
    step.assertions = [];
    step.response = null;
    step.failure = { kind: MonitorFailureKind.timeout, reason: 'no response in 30000 ms' };
    const [message] = service.render(
      reportOf([check]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.failures)],
      links,
    );
    expect(message?.body.attachments[0]?.text).toBe(
      [
        '*alpha* failed at step 2 of 3: Create widget (attempt 2 of 3)',
        '• timeout: no response in 30000 ms',
      ].join('\n'),
    );
  });

  it('caps failed assertions at five', () => {
    const check = failedCheck('alpha');
    const step = check.steps[1];
    if (step === undefined) {
      throw new Error('fixture has no second step');
    }
    step.assertions = Array.from({ length: 7 }, (_, index) => ({
      description: `json $.a${index}`,
      status: MonitorStepStatus.failed,
      expected: 'equals 1',
      actual: '2',
    }));
    const [message] = service.render(
      reportOf([check]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.failures)],
      links,
    );
    const bullets = (message?.body.attachments[0]?.text ?? '')
      .split('\n')
      .filter((line) => line.startsWith('• `'));
    expect(bullets).toHaveLength(5);
  });

  it('renders a recovered card', () => {
    const [message] = service.render(
      reportOf([passedCheck('alpha')]),
      [transitionOf({ isRecovered: true, failedRuns: 3 })],
      [routeOf(['alpha'], MonitorNotifyMode.failures)],
      links,
    );
    const card = message?.body.attachments[0];
    expect(card?.color).toBe('#2EB67D');
    expect(card?.fields?.[0]).toEqual({
      title: 'Status',
      value: 'Recovered (after 3 failed runs)',
      short: true,
    });
  });

  it('puts failed checks first, caps at five', () => {
    const names = ['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'z-failed'];
    const checks = names.map((name) =>
      name === 'z-failed' ? failedCheck(name) : passedCheck(name),
    );
    const [message] = service.render(
      reportOf(checks),
      [],
      [routeOf(names, MonitorNotifyMode.everyRun)],
      links,
    );
    const attachments = message?.body.attachments ?? [];
    expect(attachments.map((attachment) => attachment.title)).toEqual([
      'nightly: z-failed',
      'nightly: a1',
      'nightly: a2',
      'nightly: a3',
      'nightly: b1',
      undefined,
    ]);
    expect(attachments[5]).toEqual({ color: '#2EB67D', text: '…and 2 more' });
  });

  it('renders missed runs', () => {
    const [message] = service.render(
      reportOf([passedCheck('alpha')]),
      [
        transitionOf({
          missedRuns: 4,
          lastRunAt: new Date('2026-12-11T08:05:00.000Z'),
          gapMs: 115 * 60_000,
          intervalMs: 5 * 60_000,
        }),
      ],
      [routeOf(['alpha'], MonitorNotifyMode.failures)],
      links,
    );
    expect(message?.body.text.split('\n')[1]).toBe(
      '⚠️ Missed runs: *alpha* last ran 2026-12-11 08:05 UTC, 115 min ago; about 4 runs missed (every 5m)',
    );
  });

  it('renders invalid files', () => {
    const invalid: IDiagnostic = {
      code: 'Monitor/CheckFileInvalid',
      severity: DiagnosticSeverity.error,
      message: 'monitors/broken.monitor.yml fails the schema',
      location: {
        spec: null,
        config: { file: 'monitors/broken.monitor.yml', line: 1, column: 1, keyPath: '' },
        surface: null,
      },
      target: null,
      fix: null,
    };
    const [message] = service.render(
      reportOf([failedCheck('alpha')], [invalid]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.failures)],
      links,
    );
    expect(message?.body.text.split('\n')[1]).toBe(
      '⚠️ 1 check file(s) not run: monitors/broken.monitor.yml (Monitor/CheckFileInvalid)',
    );
  });

  it('sends nothing when every notify: failures check passed', () => {
    expect(
      service.render(
        reportOf([passedCheck('alpha')]),
        [],
        [routeOf(['alpha'], MonitorNotifyMode.failures)],
        links,
      ),
    ).toEqual([]);
  });

  it('posts on failure under notify: failures', () => {
    const messages = service.render(
      reportOf([failedCheck('alpha'), passedCheck('beta')]),
      [],
      [routeOf(['alpha', 'beta'], MonitorNotifyMode.failures)],
      links,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]?.body.attachments.map((attachment) => attachment.title)).toEqual([
      'nightly: alpha',
    ]);
  });

  it('links View full run to the CI run URL', () => {
    const [message] = service.render(
      reportOf([passedCheck('alpha')]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.everyRun)],
      { ...links, editCheckBaseUrl: null },
    );
    expect(message?.body.text).toBe(
      'Monitor run completed. <https://ci.example.test/acme/widgets/actions/runs/42|View full run>',
    );
  });

  it('names the report path when there is no run URL', () => {
    const [message] = service.render(
      reportOf([passedCheck('alpha')]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.everyRun)],
      {
        ...links,
        viewRunUrl: null,
        editCheckBaseUrl: null,
        reportPath: '/var/lib/stainlex/reports/2026-12-11T10-00-00Z.html',
      },
    );
    expect(message?.body.text).toBe(
      'Monitor run completed. Full report saved at /var/lib/stainlex/reports/2026-12-11T10-00-00Z.html.',
    );
  });

  it('never puts the webhook URL or a secret in the body', () => {
    const secret = 'sk_live_SENTINEL_2';
    const redactionSet = new SecretRedactionService().buildRedactionSet(
      { SLACK_WEBHOOK_URL: webhookUrl, API_KEY: secret },
      ['SLACK_WEBHOOK_URL', 'API_KEY'],
    );
    const [message] = service.render(
      reportOf([failedCheck('alpha', `{"echo":"${secret}","hook":"${webhookUrl}"}`)]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.failures)],
      { ...links, redactionSet },
    );
    const serialized = JSON.stringify(message);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain(webhookUrl);
    expect(serialized).not.toContain('SENTINEL');
    expect(message?.body.attachments[0]?.text).toContain(
      '{"echo":"{{env.API_KEY}}","hook":"{{env.SLACK_WEBHOOK_URL}}"}',
    );
    expect(message?.webhookReference).toBe(webhookReference);
  });
  it('leaves the body valid when the redaction set holds true, text and title', () => {
    const plain = service.render(
      reportOf([failedCheck('alpha')]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.failures)],
      links,
    );
    const redactionSet = new SecretRedactionService().buildRedactionSet(
      { FLAG: 'true', KEY: 'text', NAME: 'title' },
      ['FLAG', 'KEY', 'NAME'],
    );
    const [message] = service.render(
      reportOf([failedCheck('alpha')]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.failures)],
      { ...links, redactionSet },
    );
    const card = message?.body.attachments[0];
    expect(card?.fields?.every((field) => field.short)).toBe(true);
    expect(Object.keys(card ?? {})).toEqual(Object.keys(plain[0]?.body.attachments[0] ?? {}));
    expect(message?.body.attachments).toHaveLength(1);
  });

  it('escapes an HTML error page and a channel ping in an excerpt', () => {
    const [message] = service.render(
      reportOf([failedCheck('alpha', '<html><body>502 & <!channel></body></html>')]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.failures)],
      links,
    );
    const text = message?.body.attachments[0]?.text ?? '';
    expect(text).toContain(
      '&lt;html&gt;&lt;body&gt;502 &amp; &lt;!channel&gt;&lt;/body&gt;&lt;/html&gt;',
    );
    expect(text).not.toContain('<!channel>');
  });

  it('escapes a check name but keeps its own links raw', () => {
    const [message] = service.render(
      reportOf([passedCheck('a<b>&c')]),
      [],
      [routeOf(['a<b>&c'], MonitorNotifyMode.everyRun)],
      links,
    );
    expect(message?.body.attachments[0]?.title).toBe('nightly: a&lt;b&gt;&amp;c');
    expect(message?.body.text).toContain('|View full run>');
  });

  it('renders a skipped check as a red Skipped card', () => {
    const skipped = checkOf('alpha', MonitorCheckStatus.skipped, []);
    const [message] = service.render(
      reportOf([skipped]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.failures)],
      links,
    );
    const card = message?.body.attachments[0];
    expect(card?.color).toBe('#D93F0B');
    expect(card?.fields?.[0]?.value).toBe('Skipped');
    expect(card?.text).toBe('*alpha* was skipped');
  });

  it('fills Scripts passed from the step script counts', () => {
    const check = passedCheck('alpha');
    const [first, second] = check.steps;
    if (first === undefined || second === undefined) {
      throw new Error('fixture has no steps');
    }
    first.scriptsRun = 2;
    first.scriptsPassed = 2;
    second.scriptsRun = 1;
    second.scriptsPassed = 0;
    const [message] = service.render(
      reportOf([check]),
      [],
      [routeOf(['alpha'], MonitorNotifyMode.everyRun)],
      links,
    );
    expect(message?.body.attachments[0]?.fields?.[5]).toEqual({
      title: 'Scripts passed',
      value: '2 of 3',
      short: true,
    });
  });
});
