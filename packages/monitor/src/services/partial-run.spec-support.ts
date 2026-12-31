import { SpecPointerService } from '@stainlex/openapi';
import { vi } from 'vitest';
import { createAlertChannel } from '../alert-channel.wiring.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IMonitorHttpRequest } from '../interfaces/i-monitor-http-request.js';
import type { IMonitorModuleParts } from '../interfaces/i-monitor-module-parts.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorRunRequest } from '../interfaces/i-monitor-run-request.js';
import type { IWebhookEventBody } from '../interfaces/i-webhook-event-body.js';
import type { IHttpRequester } from '../ports/http-requester.port.js';
import type { IMonitorStateStore } from '../ports/monitor-state-store.port.js';
import { letWorkGoOn } from '../test-support/crypto-work.spec-support.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckRunService } from './check-run.service.js';
import { FileRunReportStore } from './file.run-report-store.js';
import { GlobalClock } from './global.clock.js';
import { GlobalMonotonicClock } from './global.monotonic-clock.js';
import { GlobalRandom } from './global.random.js';
import { GlobalTimer } from './global.timer.js';
import { MonitorRunService } from './monitor-run.service.js';
import { NotificationService } from './notification.service.js';
import { StepExecutorService } from './step-executor.service.js';
import { WebhookSlackNotifier } from './webhook.slack-notifier.js';
import type { SpecHost, VersionedHistoryStore } from './versioned-stores.spec-support.js';

/** How a check's endpoint answers: its status, and after how long. */
export interface ISpecAnswer {
  status: number;
  afterMs: number;
}

/** A network on the fake timers: a GET answers as its check is told to, a POST is recorded and accepted. */
export class AnsweringNetwork implements IHttpRequester {
  /** The bodies of the webhook channel's events, in order. */
  readonly events: IWebhookEventBody[] = [];

  /** How many Slack messages were posted. */
  slackPosts = 0;

  /** When the first POST was made, in milliseconds after the spec's start; `null` before it. */
  firstPostAfterMs: number | null = null;

  constructor(
    private readonly host: SpecHost,
    readonly answers: Record<string, ISpecAnswer>,
  ) {}

  /** The events as `<type> <check>`. */
  get eventNames(): string[] {
    return this.events.map(({ type, data }) => `${type} ${data.check?.name ?? ''}`);
  }

  send(request: IMonitorHttpRequest, signal: AbortSignal): Promise<IMonitorHttpExchange> {
    if (this.host.isKilled) {
      return new Promise(() => undefined);
    }
    if (request.method === 'POST') {
      this.recordPost(request);
      return Promise.resolve(this.exchange(200, null));
    }
    const { status, afterMs } = this.answers[new URL(request.url).pathname.slice(1)] ?? {
      status: 200,
      afterMs: 0,
    };
    return new Promise((resolve) => {
      const handle = setTimeout(() => resolve(this.exchange(status, null)), afterMs);
      signal.addEventListener('abort', () => {
        clearTimeout(handle);
        const failure = { kind: MonitorFailureKind.network, reason: 'aborted' };
        resolve(this.exchange(0, failure));
      });
    });
  }

  private recordPost({ url, body }: IMonitorHttpRequest): void {
    this.firstPostAfterMs ??= this.host.elapsedMs();
    if (url.endsWith('/slack')) {
      this.slackPosts += 1;
      return;
    }
    this.events.push(JSON.parse(new TextDecoder().decode(body ?? undefined)) as IWebhookEventBody);
  }

  private exchange(status: number, failure: IMonitorHttpExchange['failure']): IMonitorHttpExchange {
    return { status, headers: {}, body: new Uint8Array(), timeMs: 0, failure };
  }
}

const signingSecret = `whsec_${Buffer.from('0123456789abcdef0123456789abcdef').toString('base64')}`;

/**
 * Writes a check directory: one check for each name, requesting `/<name>`, with a Slack and a webhook channel.
 *
 * @param names - the checks' names.
 * @param lines - extra top-level lines of each check file, such as its schedule.
 * @param settingsLines - extra top-level lines of `config.yml`, such as its quorum.
 * @returns the directory.
 */
export function writeCheckDirectory(
  names: readonly string[],
  lines: readonly string[] = [],
  settingsLines: readonly string[] = [],
): string {
  const checks = names.map((name): [string, string] => [
    `${name}.monitor.yml`,
    [
      `name: ${name}`,
      'timeoutMs: 120000',
      ...lines,
      'steps:',
      `  - request: { method: GET, url: "http://127.0.0.1:1/${name}" }`,
      '    assert: [{ source: status, is: equals, value: 200 }]',
      '',
    ].join('\n'),
  ]);
  return writeMonitorDirectory({
    ...Object.fromEntries(checks),
    'config.yml': `channels:
  audit: { webhook: { url: "{{env.AUDIT_URL}}", secret: "{{env.AUDIT_SECRET}}" }, default: true }
  team: { slack: { webhook: "{{env.HOOK_TEAM}}" }, default: true }
${settingsLines.map((line) => `${line}\n`).join('')}`,
  });
}

/** What one run of a spec goes over. */
export interface ISpecRun {
  directory: string;
  network: AnsweringNetwork;
  stateStore: IMonitorStateStore;
  /** `null` for a run with no `--history`. */
  historyStore: VersionedHistoryStore | null;
  request?: Partial<IMonitorRunRequest>;
  signal?: AbortSignal;
}

/** What one run is built from: the run itself, and the parts a daemon over it shares. */
export interface ISpecRunParts {
  service: MonitorRunService;
  parts: Pick<
    IMonitorModuleParts,
    'clock' | 'timer' | 'stateStore' | 'reportStore' | 'httpRequester'
  >;
}

/**
 * Builds the run service of a spec on the fake timers.
 *
 * @param run - the network and the stores.
 * @returns the service and its parts.
 */
export function buildRunService({ network, stateStore, historyStore }: ISpecRun): ISpecRunParts {
  const clock = new GlobalClock();
  const timer = new GlobalTimer();
  const slackNotifier = new WebhookSlackNotifier(network);
  const channelParts = { clock, httpRequester: network, slackNotifier };
  const parts = {
    clock,
    timer,
    httpRequester: network,
    random: new GlobalRandom(),
    stateStore,
    createRunHistoryStore: (): VersionedHistoryStore => {
      if (historyStore === null) {
        throw new Error('a run with no history builds no history store');
      }
      return historyStore;
    },
    reportStore: new FileRunReportStore(),
    loadApiModel: { load: (): Promise<null> => Promise.resolve(null) },
    validatorSource: new AjvCompilingValidatorSource(),
  };
  const executor = new StepExecutorService(
    network,
    timer,
    new RefusingScriptSandbox(),
    new SpecPointerService(),
  );
  const service = new MonitorRunService(
    buildCheckFileLoader(),
    new CheckRunService(executor, timer, new GlobalMonotonicClock(), '1.2.3'),
    new NotificationService(
      (name, config) => createAlertChannel(name, config, channelParts),
      timer,
    ),
    parts,
  );
  return { service, parts };
}

/**
 * The request of a spec's run: every check of the directory, with history when the run has a store for it.
 *
 * @param run - the directory, the history store and what the spec changes.
 * @returns the request.
 */
export function buildRunRequest({
  directory,
  historyStore,
  request,
}: ISpecRun): IMonitorRunRequest {
  return {
    checkDirectory: directory,
    statePath: `${directory}/state/state.json`,
    names: [],
    isDueOnly: false,
    environmentName: null,
    label: null,
    concurrency: 16,
    runnerIntervalMs: null,
    runnerLabel: null,
    isNotifying: true,
    repositoryRoot: directory,
    reportPath: null,
    overlapSkippedByName: new Map(),
    hostTimeLimitMs: null,
    location: 'default',
    history: historyStore === null ? null : 'history',
    dashboard: null,
    includesDashboardExcerpts: true,
    environment: {
      AUDIT_URL: 'http://127.0.0.1:1/audit',
      AUDIT_SECRET: signingSecret,
      HOOK_TEAM: 'http://127.0.0.1:1/slack',
    },
    buildSource: {
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
    },
    ...request,
  };
}

/**
 * Starts one run on the fake timers.
 *
 * @param run - the directory, the network and the stores.
 * @returns the run's report, once the spec has moved the time on.
 */
export function startRun(run: ISpecRun): Promise<IMonitorRunReport> {
  const signal = run.signal ?? new AbortController().signal;
  return buildRunService(run).service.run(buildRunRequest(run), signal);
}

/**
 * Moves the fake time on in steps of half a second. It stands still while real work such as signing is under way.
 *
 * @param isDone - whether to stop.
 */
export async function advanceUntil(isDone: () => boolean): Promise<void> {
  while (!isDone()) {
    await vi.advanceTimersByTimeAsync(500);
    await letWorkGoOn();
  }
}

/**
 * Moves the fake time on until the run has ended.
 *
 * @param running - the run, or the daemon.
 * @returns what it gave.
 */
export async function runToEnd<T>(running: Promise<T>): Promise<T> {
  const run = { isEnded: false };
  const ended = running.finally(() => {
    run.isEnded = true;
  });
  await advanceUntil(() => run.isEnded);
  return ended;
}
