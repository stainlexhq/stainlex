import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { afterEach, describe, expect, it } from 'vitest';

import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { ComparisonOperator } from '../enums/comparison-operator.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { ISlackRunLinks } from '../interfaces/i-slack-run-links.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { HtmlRunReportService } from './html-run-report.service.js';

const directories: string[] = [];
const sentinels = new SecretSentinelScanner(1);
const [secret = ''] = sentinels.values;
const hostile = '<script>alert("x")</script>';

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** The run's links, its redaction set holding the sentinel as `API_KEY`. */
const links: ISlackRunLinks = {
  viewRunUrl: null,
  editCheckBaseUrl: null,
  editCheckPaths: new Map(),
  reportPath: '.stainlex/monitor-report.html',
  runnerLabel: `runner ${hostile}`,
  environmentName: `staging ${secret}`,
  redactionSet: { secrets: [{ name: 'API_KEY', value: secret }] },
};

/** A report with one failed check whose every string is hostile or holds the sentinel. */
const report: IMonitorRunReport = {
  schemaVersion: 1,
  label: `nightly ${hostile}`,
  startedAt: '2026-12-11T10:00:00.000Z',
  finishedAt: '2026-12-11T10:00:01.000Z',
  isFailing: true,
  checks: [
    {
      name: `cards ${hostile}`,
      file: 'monitors/cards.monitor.yml',
      status: MonitorCheckStatus.failed,
      attempts: 2,
      maxAttempts: 2,
      durationMs: 120.4,
      steps: [
        {
          index: 1,
          label: `GET /cards?key=${secret}`,
          status: MonitorStepStatus.failed,
          failure: { kind: MonitorFailureKind.assertion, reason: `"quoted" & 'single' ${secret}` },
          request: { method: 'GET', url: `https://api.example.test/cards?key=${secret}` },
          response: {
            status: 500,
            timeMs: 42,
            sizeBytes: 30,
            excerpt: `<img src=x onerror=alert(1)> ${secret}`,
          },
          assertions: [
            {
              description: 'status equals 200',
              status: MonitorStepStatus.failed,
              expected: 'equals 200',
              actual: `500 <b>${secret}</b>`,
            },
          ],
          extracted: [],
          logLines: [`log ${hostile} ${secret}`],
          scriptsRun: 1,
          scriptsPassed: 0,
        },
      ],
      recovered: false,
      missedRuns: 0,
      overlapSkipped: 0,
    },
  ],
  notifications: [],
  diagnostics: [],
};

/** Renders the report, writes it through the file store into a new directory and returns the file's bytes. */
async function writeReport(): Promise<Buffer> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-html-report-'));
  directories.push(directory);
  const path = join(directory, 'nested', 'report.html');
  await new FileRunReportStore().write(path, new HtmlRunReportService().render(report, [], links));
  return readFileSync(path);
}

describe('HtmlRunReportService (F48, task 941)', () => {
  it('writes a self-contained HTML report with no script tag and every value escaped and redacted', async () => {
    const html = (await writeReport()).toString('utf8');
    expect(html.startsWith('<!DOCTYPE html>\n')).toBe(true);
    expect(html.endsWith('</body>\n</html>\n')).toBe(true);
    expect(html.toLowerCase()).not.toContain('<script');
    expect(html).not.toMatch(/<(?:img|link|iframe|object|embed)\b|<[^>]*\s(?:src|href)=(?!"#)/i);
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; {{env.API_KEY}}');
    expect(html).toContain('&quot;quoted&quot; &amp; &#39;single&#39; {{env.API_KEY}}');
    expect(html).toContain('<dt>Scripts passed</dt><dd>0 of 1</dd>');
    expect(html).toContain('<dt>Environment</dt><dd>staging {{env.API_KEY}}</dd>');
    expect(html).toContain('<li class="step failed"><header><span class="ix">1</span>');
    expect(html).toContain('<dt>Time</dt><dd>42 ms</dd>');
    expect(html).not.toContain('\r');
    expect(sentinels.scanTexts([html])).toEqual([]);
  });

  it('shows a failed matchesSchema as its schema error in the HTML report', () => {
    const schemaReport: IMonitorRunReport = {
      ...report,
      checks: report.checks.map((check) => ({
        ...check,
        steps: check.steps.map((step) => ({
          ...step,
          assertions: [
            {
              description: 'matchesSchema',
              status: MonitorStepStatus.failed,
              expected: 'matchesSchema',
              actual: 'at /total: expected number, got "84.00"',
            },
          ],
        })),
      })),
    };
    const html = [...new HtmlRunReportService().render(schemaReport, [], links)].join('');
    expect(html).toContain(
      '<td data-label="Assertion"><code>matchesSchema</code></td><td data-label="Expected">&ndash;</td>' +
        '<td data-label="Actual" class="actual-fail"><code>at /total: expected number, got &quot;84.00&quot;</code></td>',
    );
    expect(html).not.toContain('<td data-label="Expected"><code>matchesSchema</code>');
  });

  it('writes identical HTML bytes for the same run report', async () => {
    const first = await writeReport();
    const second = await writeReport();
    expect(first.equals(second)).toBe(true);
  });
});

/** A passed check, recovered on its second attempt, with a step that extracted names and one that never ran. */
const recoveredCheck: IMonitorCheckResult = {
  name: 'orders',
  file: 'monitors/orders.monitor.yml',
  status: MonitorCheckStatus.passed,
  attempts: 2,
  maxAttempts: 3,
  durationMs: 310.6,
  steps: [
    {
      index: 1,
      label: 'create order',
      status: MonitorStepStatus.passed,
      failure: null,
      request: { method: 'POST', url: `https://api.example.test/orders?token=${secret}` },
      response: { status: 201, timeMs: 88, sizeBytes: 512, excerpt: `{"token":"${secret}"}` },
      assertions: [
        {
          description: 'status equals 201',
          status: MonitorStepStatus.passed,
          expected: 'equals 201',
          actual: '201',
        },
      ],
      extracted: ['orderId', 'etag'],
      logLines: [],
      scriptsRun: 0,
      scriptsPassed: 0,
    },
    {
      index: 2,
      label: 'pause',
      status: MonitorStepStatus.notRun,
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
  overlapSkipped: 2,
};

/** The fixture report plus the recovered check, a skipped check, a failed Slack message and a diagnostic. */
const fullReport: IMonitorRunReport = {
  ...report,
  checks: [
    ...report.checks,
    recoveredCheck,
    {
      ...recoveredCheck,
      name: 'skipped-one',
      status: MonitorCheckStatus.skipped,
      attempts: 0,
      steps: [],
    },
  ],
  notifications: [
    {
      webhook: '{{env.SLACK_WEBHOOK}}',
      status: MonitorNotificationStatus.failed,
      reason: `channel_not_found ${secret}`,
    },
  ],
  diagnostics: [
    {
      code: 'Monitor/CheckFileInvalid',
      severity: DiagnosticSeverity.error,
      message: `monitors/bad.monitor.yml is not valid ${secret}`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    },
  ],
};

/** The recovered check's transition: it failed the 3 runs before this one. */
const transitions: ICheckTransition[] = [
  {
    checkName: 'orders',
    isRecovered: true,
    isNewlyFailing: false,
    failedRuns: 3,
    failingSince: null,
    missedRuns: 0,
    lastRunAt: null,
    gapMs: null,
    intervalMs: null,
  },
];

describe('HtmlRunReportService in the stainlex theme (F48, task 1218)', () => {
  const html = [...new HtmlRunReportService().render(fullReport, transitions, links)].join('');

  it('renders the same content in the new layout', () => {
    for (const fact of [
      '<dt>Label</dt><dd>nightly &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</dd>',
      '<dt>Started</dt><dd>2026-12-11T10:00:00.000Z</dd>',
      '<dt>Finished</dt><dd>2026-12-11T10:00:01.000Z</dd>',
      '<dt>Runner</dt><dd>runner &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</dd>',
      '<dt>Environment</dt><dd>staging {{env.API_KEY}}</dd>',
      '<dt>Checks</dt><dd>1 passed, 1 failed, 1 skipped of 3</dd>',
      '<dt>Slack messages</dt><dd>0 sent, 1 failed</dd>',
      '<dt>Result</dt><dd>Failing</dd>',
      '<dt>Requests executed</dt><dd>1</dd>',
      '<dt>Assertions passed</dt><dd>1 of 1</dd>',
      '<dt>Total response time (ms)</dt><dd>88</dd>',
    ]) {
      expect(html).toContain(fact);
    }
    expect(html).toContain('<h1 class="failing">Run failed</h1>');
    expect(html).toContain('<span class="st pass">Recovered (after 3 failed runs)</span>');
    expect(html).toContain('<span class="st muted">Skipped</span>');
    expect(html).toContain('attempt 2 of 3, 311 ms. <code>monitors/orders.monitor.yml</code>');
    expect(html).toContain(
      'This check skipped 2 scheduled runs while the previous run was still going.',
    );
    expect(html).toContain('<b>POST</b> https://api.example.test/orders?token={{env.API_KEY}}');
    expect(html).toContain('<span>Extracted</span> <code>orderId</code>, <code>etag</code>');
    expect(html).toContain('<code>equals 201</code></td><td data-label="Actual"><code>201</code>');
    expect(html).toContain(
      '<li class="step notRun"><header><span class="ix">2</span><h3>pause</h3>',
    );
    expect(html).toContain(
      '<span class="st muted">Not run</span><p class="req">No request sent</p>',
    );
    expect(html).toContain('<summary>Show 2 steps</summary>');
    expect(html).toContain('channel_not_found {{env.API_KEY}}');
    expect(html).toContain(
      '<li>Monitor/CheckFileInvalid (error): monitors/bad.monitor.yml is not valid {{env.API_KEY}}</li>',
    );
    expect(html).toContain('<a href="#check-2">orders</a>');
    expect(html).toContain(
      '<section class="check passed" id="check-2" aria-labelledby="check-2-title">',
    );
    expect(html).toContain('@media (prefers-color-scheme:dark)');
    expect(sentinels.scanTexts([html])).toEqual([]);
  });

  it('requests nothing when opened', () => {
    expect(html.toLowerCase()).not.toMatch(
      /<script|<link|<img|<iframe|<object|<embed|@import|fetch\(/,
    );
    expect(html).not.toMatch(/<[a-z][^>]*\ssrc=/i);
    const hrefs = [...html.matchAll(/\shref="([^"]*)"/g)].map((match) => match[1] ?? '');
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((href) => !href.startsWith('#'))).toEqual([]);
    const urls = [...html.matchAll(/url\(([^)]{0,40})/g)].map((match) => match[1] ?? '');
    expect(urls).toHaveLength(2);
    expect(urls.filter((url) => !url.startsWith('data:font/woff2;base64,'))).toEqual([]);
  });
});

describe('HtmlRunReportService with M17 run fields (F48, tasks 1203 and 1241)', () => {
  /** Renders a report and joins its chunks. */
  const renderHtml = (runReport: IMonitorRunReport): string =>
    [...new HtmlRunReportService().render(runReport, [], links)].join('');

  it('shows the run id, and the location only when it is not default', () => {
    const away = renderHtml({
      ...report,
      runId: '01JFRB3W5Q8K2M7T4N6V9X0C1D',
      location: 'eu-west',
    });
    expect(away).toContain(
      '<dl class="facts"><div><dt>Run</dt><dd>01JFRB3W5Q8K2M7T4N6V9X0C1D</dd></div>',
    );
    expect(away).toContain('<div><dt>Location</dt><dd>eu-west</dd></div></dl>\n</div></header>');
    expect(away.match(/<dt>Location<\/dt>/g)).toHaveLength(2);

    const home = renderHtml({
      ...report,
      runId: '01JFRB3W5Q8K2M7T4N6V9X0C1D',
      location: 'default',
    });
    expect(home).toContain('<dt>Run</dt>');
    expect(home).not.toContain('<dt>Location</dt>');

    const older = renderHtml(report);
    expect(older).not.toContain('<dt>Run</dt>');
    expect(older).not.toContain('<dt>Location</dt>');
  });

  it('shows a condition block that did not hold, its evidence and its skipped steps', () => {
    const [failedCheck] = report.checks;
    const [firstStep] = failedCheck?.steps ?? [];
    if (failedCheck === undefined || firstStep === undefined) {
      throw new Error('the fixture has a check with a step');
    }
    const blockStep = {
      ...firstStep,
      index: 2,
      label: 'if plan is pro',
      status: MonitorStepStatus.passed,
      failure: null,
      request: null,
      response: null,
      assertions: [],
      logLines: [],
      scriptsRun: 0,
      scriptsPassed: 0,
      condition: {
        left: `free ${secret}`,
        right: 'pro',
        is: ComparisonOperator.equals,
        isMet: false,
      },
    };
    const skippedStep = {
      ...blockStep,
      index: 3,
      label: 'pro feature',
      status: MonitorStepStatus.skipped,
    };
    const { condition: _evidence, ...skippedWithoutEvidence } = skippedStep;
    const html = renderHtml({
      ...report,
      checks: [
        {
          ...failedCheck,
          steps: [
            firstStep,
            blockStep,
            skippedWithoutEvidence,
            { ...skippedWithoutEvidence, index: 4 },
          ],
        },
      ],
    });
    expect(html).toContain('<p class="retry">condition false: steps 3–4 skipped</p>');
    expect(html).toContain(
      '<span>Condition</span> <code>free {{env.API_KEY}} equals pro</code> did not hold, so its steps were skipped',
    );
    expect(html).toContain(
      '<span class="ix">3</span><h3>pro feature</h3><span class="st muted">Skipped</span>',
    );
    expect(sentinels.scanTexts([html])).toEqual([]);
  });
});

describe('HtmlRunReportService deliveries (F48 M17, task 1223)', () => {
  const failedEmail: IDeliveryResult = {
    channel: 'oncall',
    kind: AlertChannelKind.email,
    event: AlertEventKind.run,
    checks: ['orders'],
    status: DeliveryStatus.failed,
    attempts: 3,
    httpStatus: null,
    reason: `the SMTP relay refused ${secret}`,
    claimedBy: null,
  };
  const html = [
    ...new HtmlRunReportService().render(
      { ...fullReport, deliveries: [failedEmail] },
      transitions,
      links,
    ),
  ].join('');

  it('lists every delivery with its status and redacted reason', () => {
    expect(html).toContain('<h2 id="deliveries">Deliveries</h2>');
    expect(html).toContain('<dt>Deliveries</dt><dd>0 sent, 1 failed</dd>');
    expect(html).toContain('<td data-label="Kind">email</td>');
    expect(html).toContain('<span class="st fail">Failed</span>');
    expect(html).toContain('the SMTP relay refused {{env.API_KEY}}');
    expect(sentinels.scanTexts([html])).toEqual([]);
  });

  it('shows no Deliveries section when the run made none', () => {
    const plain = [...new HtmlRunReportService().render(fullReport, transitions, links)].join('');
    expect(plain).not.toContain('id="deliveries"');
  });
});
