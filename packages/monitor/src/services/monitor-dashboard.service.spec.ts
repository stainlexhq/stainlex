import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IClock } from '@stainlex/writer-kit';
import { afterEach, describe, expect, it } from 'vitest';

import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunReportStore } from '../ports/run-report-store.port.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { GlobalTimer } from './global.timer.js';
import { MonitorDashboardService } from './monitor-dashboard.service.js';
import { RunHistoryService } from './run-history.service.js';

/** A clock fixed on the day the runs are recorded. */
const fixedClock: IClock = { now: () => new Date('2026-12-18T12:00:00.000Z') };

const directories: string[] = [];
const sentinels = new SecretSentinelScanner(1);
const [secret = ''] = sentinels.values;
const redactionSet = { secrets: [{ name: 'API_KEY', value: secret }] };
const excerptMarker = 'response-excerpt-marker';

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** A new empty directory, removed after the test. */
function createDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'monitor-dashboard-'));
  directories.push(directory);
  return directory;
}

/** Every file under a directory, by its path. */
function listFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

/** A failed check whose URL, label, excerpt, assertion and log line hold the raw sentinel secret. */
const failedCheck: IMonitorCheckResult = {
  name: 'cards',
  file: 'monitors/cards.monitor.yml',
  status: MonitorCheckStatus.failed,
  attempts: 1,
  maxAttempts: 1,
  durationMs: 700,
  steps: [
    {
      index: 2,
      label: `read card back ${secret}`,
      status: MonitorStepStatus.failed,
      failure: null,
      request: { method: 'GET', url: `https://api.example.test/cards?key=${secret}` },
      response: {
        status: 200,
        timeMs: 300,
        sizeBytes: 60,
        excerpt: `{"marker":"${excerptMarker}","token":"${secret}"}`,
      },
      assertions: [
        {
          description: 'json $.state equals "active"',
          status: MonitorStepStatus.failed,
          expected: '"active"',
          actual: `"closed ${secret}"`,
        },
      ],
      extracted: [],
      logLines: [`Authorization: Bearer ${secret}`],
      scriptsRun: 0,
      scriptsPassed: 0,
    },
  ],
  recovered: false,
  missedRuns: 0,
  overlapSkipped: 0,
};

const passedCheck: IMonitorCheckResult = {
  ...failedCheck,
  name: 'accounts',
  status: MonitorCheckStatus.passed,
  durationMs: 100,
  steps: [],
};

const skippedCheck: IMonitorCheckResult = {
  ...passedCheck,
  name: 'partner',
  status: MonitorCheckStatus.skipped,
};

/** A run report at a time, with its checks. */
function report(startedAt: string, checks: IMonitorCheckResult[]): IMonitorRunReport {
  return {
    schemaVersion: 1,
    label: `nightly ${secret}`,
    startedAt,
    finishedAt: startedAt.replace(':00.000Z', ':30.000Z'),
    isFailing: checks.some((check) => check.status === MonitorCheckStatus.failed),
    checks,
    notifications: [],
    diagnostics: [],
  };
}

/**
 * Records runs into a history directory: in `default` every check passes; in `eu-west` cards fails in the last two of
 * three runs and partner is skipped in the second.
 */
async function recordHistory(history: string): Promise<void> {
  const service = new RunHistoryService();
  const store = new FileRunHistoryStore(history);
  const scope = {
    store,
    history,
    keepDays: 30,
    failureDetailKept: 100,
    clock: fixedClock,
    timer: new GlobalTimer(),
    redactionSet,
  };
  const allPassing = [
    passedCheck,
    { ...failedCheck, status: MonitorCheckStatus.passed },
    { ...skippedCheck, status: MonitorCheckStatus.passed },
  ];
  const runs: Array<[string, string, IMonitorCheckResult[]]> = [
    ['default', '2026-12-17T09:00:00.000Z', allPassing],
    ['default', '2026-12-18T09:00:00.000Z', allPassing],
    ['eu-west', '2026-12-18T09:00:00.000Z', allPassing],
    ['eu-west', '2026-12-18T09:05:00.000Z', [passedCheck, failedCheck, skippedCheck]],
    ['eu-west', '2026-12-18T09:10:00.000Z', [passedCheck, failedCheck]],
  ];
  for (const [index, [location, startedAt, checks]] of runs.entries()) {
    const diagnostics = await service.record(
      {
        report: report(startedAt, checks),
        runId: `01RUN${index}`,
        location,
        deliveries: [],
        heartbeat: null,
      },
      scope,
    );
    expect(diagnostics).toEqual([]);
  }
}

/**
 * Records `count` runs a minute apart from 10:00 on 2026-12-18 at one location, each with the same checks and
 * deliveries.
 */
async function recordRuns(
  history: string,
  location: string,
  count: number,
  run: Pick<IMonitorRunReport, 'checks'> & Pick<IRunHistoryRecord, 'deliveries'>,
): Promise<void> {
  const { checks, deliveries } = run;
  const service = new RunHistoryService();
  const scope = {
    store: new FileRunHistoryStore(history),
    history,
    keepDays: 30,
    failureDetailKept: 100,
    clock: fixedClock,
    timer: new GlobalTimer(),
    redactionSet,
  };
  for (let minute = 0; minute < count; minute += 1) {
    const startedAt = new Date(Date.UTC(2026, 11, 18, 10, minute)).toISOString();
    const runId = `${location}-${String(minute).padStart(3, '0')}`;
    const source = {
      report: report(startedAt, checks),
      runId,
      location,
      deliveries,
      heartbeat: null,
    };
    expect(await service.record(source, scope)).toEqual([]);
  }
}

/** A delivery of a failing run's alert. */
function delivery(
  channel: string,
  status: DeliveryStatus,
  httpStatus: number,
  reason: string | null,
): IDeliveryResult {
  const kind = channel === 'team-slack' ? AlertChannelKind.slack : AlertChannelKind.webhook;
  const attempts = status === DeliveryStatus.failed ? 3 : 1;
  const event = AlertEventKind.failed;
  return {
    channel,
    kind,
    event,
    checks: ['cards'],
    status,
    attempts,
    httpStatus,
    reason,
    claimedBy: null,
  };
}

/** Writes the dashboard of the given histories into a new directory. */
async function writeDashboard(
  histories: string[],
  includesExcerpts = true,
  reportStore: IRunReportStore = new FileRunReportStore(),
): Promise<{ out: string; outcome: Awaited<ReturnType<MonitorDashboardService['write']>> }> {
  const out = join(createDirectory(), 'site');
  const service = new MonitorDashboardService(
    (history) => new FileRunHistoryStore(history),
    reportStore,
  );
  const outcome = await service.write({ histories, outputPrefix: out, includesExcerpts });
  return { out, outcome };
}

/** The text of a page under the site directory. */
function readPage(out: string, path: string): string {
  return readFileSync(join(out, path), 'utf8');
}

describe('MonitorDashboardService (F48 M17, task 1215)', () => {
  it('m17-dashboard-acceptance-1: the site opens from file:// with no request and a check page shows the failure detail', async () => {
    const history = createDirectory();
    await recordHistory(history);
    const { out, outcome } = await writeDashboard([history]);
    expect(outcome.diagnostics).toEqual([]);
    expect(outcome.isFailing).toBe(false);
    expect(listFiles(out).map((path) => path.slice(out.length + 1).replaceAll('\\', '/'))).toEqual([
      'checks/accounts.html',
      'checks/cards.html',
      'checks/partner.html',
      'index.html',
    ]);
    const index = readPage(out, 'index.html');
    expect(index).toContain('<h1 class="failing">1 check failing</h1>');
    expect(index).toContain('cards has failed in eu-west since 2026-12-18 09:05 UTC.');
    expect(index.indexOf('href="checks/cards.html"')).toBeLessThan(
      index.indexOf('href="checks/accounts.html"'),
    );
    const cards = readPage(out, 'checks/cards.html');
    expect(cards).toContain('<td data-label="Step">2, read card back {{env.API_KEY}}</td>');
    expect(cards).toContain('<code>json $.state equals &quot;active&quot;</code>');
    expect(cards).toContain('<code>&quot;closed {{env.API_KEY}}&quot;</code>');
    expect(cards).toContain(excerptMarker);
    expect(cards).toContain('<a href="../index.html">All checks</a>');
    expect(cards).not.toContain('Alerts sent');
  });

  it('renders the same bytes twice from the same history', async () => {
    const history = createDirectory();
    await recordHistory(history);
    const first = await writeDashboard([history]);
    const second = await writeDashboard([history]);
    for (const path of ['index.html', 'checks/cards.html', 'checks/accounts.html']) {
      expect(readPage(second.out, path)).toBe(readPage(first.out, path));
    }
  });

  it('shows a column per location', async () => {
    const history = createDirectory();
    await recordHistory(history);
    const index = readPage((await writeDashboard([history])).out, 'index.html');
    expect(index).toContain(
      '<th scope="col">Check</th><th scope="col">default</th><th scope="col">eu-west</th>',
    );
    expect(index).toContain(
      '<td class="loc" data-label="default"><span class="st pass">Passed</span>',
    );
    expect(index).toContain(
      '<td class="loc" data-label="eu-west"><span class="st fail">Failing</span>',
    );
    expect(index).toContain(
      'aria-label="Last 3 runs in eu-west: 1 passed, 2 failed. Oldest on the left."',
    );
    const cards = readPage((await writeDashboard([history])).out, 'checks/cards.html');
    expect(cards).toContain('<tr><th scope="row">default</th>');
    expect(cards).toContain('<tr><th scope="row">eu-west</th>');
  });

  it('counts a skipped run against uptime, over every location', async () => {
    const history = createDirectory();
    await recordHistory(history);
    const index = readPage((await writeDashboard([history])).out, 'index.html');
    const partnerRow = index.slice(index.indexOf('href="checks/partner.html"'));
    // partner on the newest day: passed in default, passed then skipped in eu-west; the day before, passed once.
    expect(partnerRow).toContain('<td class="num up" data-label="24 h">66.66%</td>');
    expect(partnerRow).toContain('<td class="num up" data-label="7 d">75.00%</td>');
  });

  it('leaves excerpts out with --no-excerpts', async () => {
    const history = createDirectory();
    await recordHistory(history);
    const { out } = await writeDashboard([history], false);
    const pages = listFiles(out).map((path) => readFileSync(path, 'utf8'));
    expect(pages.join('')).not.toContain(excerptMarker);
    expect(pages.join('')).not.toContain('Response excerpt');
  });

  it('requests nothing when opened', async () => {
    const history = createDirectory();
    await recordHistory(history);
    const { out } = await writeDashboard([history]);
    for (const path of listFiles(out)) {
      const html = readFileSync(path, 'utf8');
      expect(html.toLowerCase()).not.toMatch(
        /<script|<link|<img|<iframe|<object|<embed|@import|fetch\(/,
      );
      // The font faces' licence comments name their sources; nothing outside a comment may.
      expect(html.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/https?:/i);
      expect(html).not.toMatch(/<[a-z][^>]*\ssrc=/i);
      const hrefs = [...html.matchAll(/\shref="([^"]*)"/g)].map((match) => match[1] ?? '');
      expect(
        hrefs.filter((href) => !/^(#|\.\.\/index\.html$|checks\/[a-z0-9-]+\.html$)/.test(href)),
      ).toEqual([]);
      const urls = [...html.matchAll(/url\(([^)]{0,40})/g)].map((match) => match[1] ?? '');
      expect(urls.filter((url) => !url.startsWith('data:font/woff2;base64,'))).toEqual([]);
    }
  });

  it('writes no sentinel secret into any page', async () => {
    const history = createDirectory();
    await recordHistory(history);
    const { out } = await writeDashboard([history]);
    const pages = listFiles(out);
    expect(pages).toHaveLength(4);
    expect(await sentinels.scanFiles(pages)).toEqual([]);
  });

  it('writes an index saying no runs are recorded for an empty history', async () => {
    const { out, outcome } = await writeDashboard([createDirectory()]);
    expect(outcome.diagnostics).toEqual([]);
    expect(outcome.writtenPaths).toHaveLength(1);
    const index = readPage(out, 'index.html');
    expect(index).toContain('<h1>No runs recorded</h1>');
    expect(index).toContain('<div><dt>Updated</dt><dd>never</dd></div>');
  });

  it('shows an unreadable summary as unavailable with HistoryUnreadable', async () => {
    const history = createDirectory();
    await recordHistory(history);
    const broken = createDirectory();
    mkdirSync(join(broken, 'history', 'summary', 'ap-south.json'), { recursive: true });
    const { out, outcome } = await writeDashboard([history, broken]);
    expect(outcome.diagnostics.map(({ code, severity }) => `${code} ${severity}`)).toEqual([
      'Monitor/HistoryUnreadable warning',
    ]);
    expect(outcome.isFailing).toBe(false);
    const index = readPage(out, 'index.html');
    expect(index).toContain(
      '<div><dt>Locations</dt><dd>default, eu-west, 1 unavailable</dd></div>',
    );
    expect(index).toContain('so that location is shown as unavailable');
  });

  it('raises DashboardUnwritable and fails when a page cannot be written', async () => {
    const refusing: IRunReportStore = {
      write: () => Promise.reject(new Error('bucket refused')),
      prune: () => Promise.resolve(),
    };
    const { outcome } = await writeDashboard([createDirectory()], true, refusing);
    expect(outcome.writtenPaths).toEqual([]);
    expect(outcome.isFailing).toBe(true);
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Monitor/DashboardUnwritable']);
  });

  it('says "for at least the last 50 runs" when a failing or skipped streak fills the kept results', async () => {
    const history = createDirectory();
    await recordRuns(history, 'default', 60, {
      checks: [failedCheck, skippedCheck],
      deliveries: [],
    });
    const index = readPage((await writeDashboard([history])).out, 'index.html');
    expect(index).toContain('cards has failed in default for at least the last 50 runs.');
    expect(index).toContain('partner was skipped in default for at least the last 50 runs.');
    expect(index).not.toContain(' since ');
  });

  it('counts the skipped runs every location shares', async () => {
    const history = createDirectory();
    await recordRuns(history, 'default', 3, {
      checks: [passedCheck, skippedCheck],
      deliveries: [],
    });
    await recordRuns(history, 'eu-west', 2, {
      checks: [passedCheck, skippedCheck],
      deliveries: [],
    });
    const index = readPage((await writeDashboard([history])).out, 'index.html');
    expect(index).toContain('partner was skipped in default and eu-west in the last 2 runs.');
  });

  it('shows the deliveries of each alerting run, and no Alerts sent for a summary without them', async () => {
    const history = createDirectory();
    await recordHistory(history);
    const before = readPage((await writeDashboard([history])).out, 'checks/cards.html');
    expect(before).not.toContain('Alerts sent');
    await recordRuns(history, 'eu-west', 1, {
      checks: [failedCheck],
      deliveries: [
        delivery('team-slack', DeliveryStatus.sent, 200, null),
        delivery(
          'incident-hook',
          DeliveryStatus.failed,
          503,
          `the endpoint answered 503 ${secret}`,
        ),
      ],
    });

    const { out } = await writeDashboard([history]);
    const cards = readPage(out, 'checks/cards.html');
    expect(cards).toContain('<h2>Alerts sent</h2>');
    expect(cards).toContain('<h3>2026-12-18 10:00 UTC, eu-west, run <code>eu-west-000</code></h3>');
    expect(cards).toContain(
      '<tr><th scope="row">incident-hook</th><td data-label="Kind">webhook</td>',
    );
    expect(cards).toContain(
      '<span class="st fail">Failed</span></td><td class="num" data-label="Attempts">3</td>',
    );
    expect(cards).toContain(
      '<td data-label="Reason">the endpoint answered 503 {{env.API_KEY}}</td>',
    );
    expect(await sentinels.scanFiles(listFiles(out))).toEqual([]);
  });

  it('writes no page outside --out for a check name that is not a check name', async () => {
    const root = createDirectory();
    const history = join(root, 'history');
    await recordRuns(history, 'default', 1, { checks: [passedCheck], deliveries: [] });
    const summaryPath = join(history, 'history', 'summary', 'default.json');
    const summary = readFileSync(summaryPath, 'utf8');
    writeFileSync(summaryPath, summary.replace('"name": "accounts"', '"name": "../../escaped"'));
    const { out, outcome } = await writeDashboard([history]);
    expect(listFiles(join(out, '..')).filter((path) => path.includes('escaped'))).toEqual([]);
    expect(outcome.writtenPaths.map((path) => path.slice(out.length + 1))).toEqual(['index.html']);
    expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Monitor/HistoryUnreadable']);
  });

  it('shows the description, file, schedule and alerts on the check page, and omits them cleanly when absent (ruling R35)', async () => {
    const bare = createDirectory();
    await recordHistory(bare);
    const bareCards = readPage((await writeDashboard([bare])).out, 'checks/cards.html');
    expect(bareCards).toContain(
      '<dl class="facts"><div><dt>File</dt><dd><code>monitors/cards.monitor.yml</code></dd></div></dl>',
    );
    expect(bareCards).not.toContain('class="lede"');
    expect(bareCards).not.toContain('<dt>Schedule</dt>');
    expect(bareCards).not.toContain('<dt>Alerts</dt>');

    const history = createDirectory();
    await recordRuns(history, 'default', 1, {
      checks: [
        {
          ...passedCheck,
          description: `Cards <API> ${secret}`,
          schedule: 'every 5m',
          alerts: ['team-slack', 'oncall'],
        },
      ],
      deliveries: [],
    });
    const { out } = await writeDashboard([history]);
    const page = readPage(out, `checks/${passedCheck.name}.html`);
    expect(page).toContain('<p class="lede">Cards &lt;API&gt; {{env.API_KEY}}</p>');
    expect(page).toContain('<div><dt>Schedule</dt><dd>every 5m</dd></div>');
    expect(page).toContain('<div><dt>Alerts</dt><dd>team-slack, oncall</dd></div>');
    expect(await sentinels.scanFiles(listFiles(out))).toEqual([]);

    const summaryPath = join(history, 'history', 'summary', 'default.json');
    const old = JSON.parse(readFileSync(summaryPath, 'utf8')) as IRunHistorySummary;
    writeFileSync(
      summaryPath,
      JSON.stringify({
        ...old,
        checks: old.checks.map(
          ({ file: _file, description: _d, schedule: _s, alerts: _a, ...check }) => check,
        ),
      }),
    );
    const oldPage = readPage(
      (await writeDashboard([history])).out,
      `checks/${passedCheck.name}.html`,
    );
    expect(oldPage).not.toContain('class="facts"');
    expect(oldPage).not.toContain('class="lede"');
  });

  it('shows a summary with a malformed deliveries field as unavailable and does not throw', async () => {
    const history = createDirectory();
    await recordRuns(history, 'default', 1, {
      checks: [failedCheck],
      deliveries: [delivery('team-slack', DeliveryStatus.sent, 200, null)],
    });
    const summaryPath = join(history, 'history', 'summary', 'default.json');
    const original = readFileSync(summaryPath, 'utf8');
    const malformed = [
      original.replace('"status": "sent"', '"status": "weird"'),
      original.replace('"deliveries": [', '"deliveries": "x", "unused": ['),
    ];
    for (const text of malformed) {
      writeFileSync(summaryPath, text);
      const { out, outcome } = await writeDashboard([history]);
      expect(outcome.diagnostics.map(({ code }) => code)).toEqual(['Monitor/HistoryUnreadable']);
      expect(outcome.isFailing).toBe(false);
      expect(readPage(out, 'index.html')).toContain('so that location is shown as unavailable');
    }
  });
});
