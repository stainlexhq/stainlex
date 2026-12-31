import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  type IHttpRequester,
  type IMonitorHttpExchange,
  type IMonitorHttpRequest,
  NodeHttpRequester,
} from '@stainlex/monitor';

import type {
  IStatuspageComponent,
  IStatuspageComponentGroup,
} from '../interfaces/i-statuspage-component.js';
import type { IStatuspageIncident } from '../interfaces/i-statuspage-incident.js';
import type { IStatuspageMetric } from '../interfaces/i-statuspage-metric.js';
import type { IStatuspagePage } from '../interfaces/i-statuspage-page.js';
import type {
  IStatuspageSubscriber,
  StatuspageSubscriberCounts,
} from '../interfaces/i-statuspage-subscriber.js';
import type { IStatuspageTemplate } from '../interfaces/i-statuspage-template.js';

const fixtureFolder = new URL('../fixtures/statuspage-account/', import.meta.url);

/** The host of the real API, which no spec may reach. */
export const statuspageOrigin = 'https://api.statuspage.io';

/** The key of the stand-in. */
export const standInKey = 'sentinelKey0123456789';

/** @returns a recorded answer (task 1800). */
export function readRecorded<TDocument>(name: string): TDocument {
  return JSON.parse(readFileSync(new URL(`${name}.json`, fixtureFolder), 'utf8')) as TDocument;
}

/** What an account holds. A spec may change it before and while it is read. */
export interface IStandInAccount {
  page: IStatuspagePage;
  /** The other pages that the key opens. */
  otherPages: IStatuspagePage[];
  components: IStatuspageComponent[];
  groups: IStatuspageComponentGroup[];
  incidents: IStatuspageIncident[];
  templates: IStatuspageTemplate[];
  metrics: IStatuspageMetric[];
  active: IStatuspageSubscriber[];
  quarantined: IStatuspageSubscriber[];
  unsubscribed: IStatuspageSubscriber[];
  counts: StatuspageSubscriberCounts;
  /** The seconds of major outage of a component on a day, by `<component>/<day>`. */
  downtime: Map<string, number>;
  /** The same of partial outage. */
  partialDowntime: Map<string, number>;
}

/** @returns the account of the recorded trial page. */
export function readRecordedAccount(): IStandInAccount {
  return {
    page: readRecorded('page'),
    otherPages: [],
    components: readRecorded('components'),
    groups: readRecorded('component-groups'),
    incidents: readRecorded('incidents'),
    templates: readRecorded('incident-templates'),
    metrics: readRecorded('metrics'),
    // A trial has none that are active or quarantined, so these are invented from the recorded ones.
    active: readRecorded<IStatuspageSubscriber[]>('subscribers-unconfirmed'),
    quarantined: readRecorded<IStatuspageSubscriber[]>('incident-subscribers').map((one) => ({
      ...one,
      quarantined_at: '2026-12-01T00:00:00Z',
    })),
    unsubscribed: readRecorded('subscribers-unsubscribed'),
    counts: readRecorded('subscriber-counts'),
    downtime: new Map(),
    partialDowntime: new Map(),
  };
}

/** One answer of the stand-in. */
export interface IStandInAnswer {
  status: number;
  /** The body; a text goes out as it is. */
  body: object | string;
  headers?: Record<string, string>;
}

/** What a spec makes the stand-in answer in place of the account; `null` for the account. */
type AnswerFirst = (path: string, request: IncomingMessage) => IStandInAnswer | null;

/** The recorded refusals that the stand-in gives. */
interface IRecordedRefusals {
  uptimeHidden: IStandInAnswer;
  uptimeBeforeStart: IStandInAnswer;
}

const notFound: IStandInAnswer = {
  status: 404,
  body: { error: 'The requested resource could not be found.' },
};

/** Cuts a page as the real one does: at most a hundred rows, only its own size counts, and page 0 of the incidents is a fault. */
function cutPage(
  rows: readonly object[],
  query: URLSearchParams,
  sizeName: 'limit' | 'per_page',
  firstPage: 0 | 1 = 1,
): IStandInAnswer {
  const size = Math.min(100, Number(query.get(sizeName) ?? 100));
  const page = Number(query.get('page') ?? firstPage) - firstPage;
  if (page < 0) return { status: 500, body: '' };
  return { status: 200, body: rows.slice(page * size, (page + 1) * size) };
}

/**
 * Statuspage's Manage API on a loopback port, as the trial page was seen to answer (raw 18). It takes the calls of
 * the real host; a call to any other is an error.
 */
export class StatuspageStandIn implements IHttpRequester {
  /** Every request that came, in order: the path below `/v1`. */
  readonly paths: string[] = [];

  /** The addresses that were asked for. */
  readonly urls: string[] = [];

  /** Whether it takes every request and never answers, as a network that hangs. */
  isSilent = false;

  /** The longest that a request may take, so that a test need not wait as long as the real client. */
  longestMs = Infinity;

  private readonly inner = new NodeHttpRequester({ nowMs: (): number => 0 });

  private constructor(
    private readonly server: Server,
    readonly account: IStandInAccount,
  ) {}

  /**
   * Starts it; close it after the test.
   *
   * @param account - what it answers from.
   */
  static async start(account: IStandInAccount): Promise<StatuspageStandIn> {
    const server = createServer((request, response) => {
      const path = (request.url ?? '').replace(/^\/v1/, '');
      standIn.paths.push(path);
      standIn.onRequest(path);
      if (standIn.isSilent) return;
      const { body, headers, status } =
        standIn.answerFirst(path, request) ?? standIn.answer(path, request);
      response.writeHead(status, headers);
      response.end(typeof body === 'string' ? body : JSON.stringify(body));
    });
    const standIn = new StatuspageStandIn(server, account);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return standIn;
  }

  /** What it answers instead; `null` for the account. */
  answerFirst: AnswerFirst = (): null => null;

  /** Is called when a request has come, before its answer. */
  onRequest: (path: string) => void = () => undefined;

  /** Stops it. */
  close(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  /** Where it listens. */
  get localOrigin(): string {
    return `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}`;
  }

  /** Sends a call for the real host here. The requester under it follows redirects as in production. */
  send(request: IMonitorHttpRequest, signal: AbortSignal): Promise<IMonitorHttpExchange> {
    this.urls.push(request.url);
    const { origin, pathname, search } = new URL(request.url);
    if (origin !== statuspageOrigin) throw new Error(`A call to ${origin}.`);
    const timeoutMs = Math.min(request.timeoutMs, this.longestMs);
    const url = `${this.localOrigin}${pathname}${search}`;
    return this.inner.send({ ...request, url, timeoutMs }, signal);
  }

  /** Answers from the account. */
  private answer(path: string, request: IncomingMessage): IStandInAnswer {
    if (request.headers.authorization !== `OAuth ${standInKey}`) {
      return { status: 401, body: { error: 'Could not authenticate' } };
    }
    const { searchParams, pathname } = new URL(path, statuspageOrigin);
    if (pathname === '/pages') {
      return cutPage([this.account.page, ...this.account.otherPages], searchParams, 'per_page');
    }
    const ownPath = `/pages/${this.account.page.id}`;
    if (pathname !== ownPath && !pathname.startsWith(`${ownPath}/`)) return notFound;
    return this.answerPage(pathname.slice(ownPath.length), searchParams);
  }

  private answerPage(path: string, query: URLSearchParams): IStandInAnswer {
    const { account } = this;
    const people = query.get('state') === 'quarantined' ? account.quarantined : account.active;
    const answers = new Map<string, IStandInAnswer>([
      ['', { status: 200, body: account.page }],
      ['/components', cutPage(account.components, query, 'per_page')],
      ['/component-groups', cutPage(account.groups, query, 'per_page')],
      ['/incidents', cutPage(account.incidents, query, 'limit')],
      ['/incident_templates', cutPage(account.templates, query, 'per_page')],
      ['/metrics', cutPage(account.metrics, query, 'per_page')],
      ['/subscribers', cutPage(people, query, 'limit', 0)],
      ['/subscribers/unsubscribed', cutPage(account.unsubscribed, query, 'per_page')],
      ['/subscribers/histogram_by_state', { status: 200, body: account.counts }],
    ]);
    return answers.get(path) ?? this.answerOne(path, query);
  }

  /** Answers for one incident, or for the uptime of one component. */
  private answerOne(path: string, query: URLSearchParams): IStandInAnswer {
    const [, list, id = '', part] = path.split('/');
    if (list === 'components' && part === 'uptime') return this.answerUptime(id, query);
    const incident = this.account.incidents.find((one) => one.id === id);
    if (list !== 'incidents' || incident === undefined) return notFound;
    const { auto_transition_to_maintenance_state } =
      readRecorded<IStatuspageIncident>('incident-scheduled');
    // The single answer has the switches that the list leaves out, and lacks `started_at`.
    return {
      status: 200,
      body: { ...incident, started_at: undefined, auto_transition_to_maintenance_state },
    };
  }

  private answerUptime(id: string, query: URLSearchParams): IStandInAnswer {
    const component = this.account.components.find((one) => one.id === id);
    if (component === undefined) return notFound;
    const { uptimeBeforeStart, uptimeHidden } = readRecorded<IRecordedRefusals>('refusals');
    if (!component.showcase) return uptimeHidden;
    const [start, end] = [String(query.get('start')), String(query.get('end'))];
    if (end < String(component.start_date)) return uptimeBeforeStart;
    const recorded = readRecorded<object>('uptime-one-day-short');
    const range = { range_start: start, range_end: end };
    const outages = {
      major_outage: countSeconds(this.account.downtime, id, start, end),
      partial_outage: countSeconds(this.account.partialDowntime, id, start, end),
    };
    return { status: 200, body: { ...recorded, ...range, ...outages, id } };
  }
}

/** @returns the seconds that a component was down on some days. */
function countSeconds(
  downtime: ReadonlyMap<string, number>,
  id: string,
  start: string,
  end: string,
): number {
  return [...downtime]
    .filter(([key]) => key >= `${id}/${start}` && key <= `${id}/${end}`)
    .reduce((sum, [, seconds]) => sum + seconds, 0);
}
