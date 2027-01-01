import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  type IHttpRequester,
  type IMonitorHttpExchange,
  type IMonitorHttpRequest,
  NodeHttpRequester,
} from '@stainlex/monitor';

import type { IJsonObject } from '../interfaces/i-json-value.js';
import type { HostAnswer, HostRule } from './fake-guarded-fetch.spec-support.js';
import type { IStandInAnswer } from './statuspage-stand-in.spec-support.js';

const fixtureFolder = new URL('../fixtures/instatus-account/', import.meta.url);

/** The host of the real API, which no spec may reach. */
export const instatusOrigin = 'https://api.instatus.com';

/** The key of the stand-in. */
export const instatusStandInKey = 'inst_sk_sentinelKey0123456789';

/** Where the readers of the recorded page find it. */
export const instatusPublicHost = 'larkmoor.instatus.com';

/** A minute after the trial page was recorded, so that what was open then still is. */
export const instatusRecordedMs = Date.parse('2026-12-03T13:05:00Z');

/** Over how long the requests to one address count (raw 20 §2). */
const limitWindowMs = 300_000;

/** @returns a recorded answer (task 1905). */
export function readInstatusFixture<TDocument>(name: string): TDocument {
  return JSON.parse(readFileSync(new URL(`${name}.json`, fixtureFolder), 'utf8')) as TDocument;
}

/** The refusals that were recorded. */
export interface IInstatusRefusals {
  badKey: IStandInAnswer;
  otherPage: IStandInAnswer;
  undocumentedAddress: IStandInAnswer;
  roleSubscribers: IStandInAnswer;
  roleMetrics: IStandInAnswer;
}

/** What an account holds. A spec may change it before and while it is read. */
export interface IInstatusAccount {
  pages: IJsonObject[];
  components: IJsonObject[];
  outages: IJsonObject[];
  incidents: IJsonObject[];
  maintenances: IJsonObject[];
  templates: IJsonObject[];
  notices: IJsonObject[];
  /** `null` for a key whose role may not read them, as the recorded one. */
  metrics: IJsonObject[] | null;
  /** The same of who is confirmed. **Their form is that of the reference: nobody has seen a real one** (raw 19 §9). */
  people: IJsonObject[] | null;
  /** The components that the public page does not show, though nothing in the answers says so. */
  unlistedIds: string[];
}

/** @returns the account of the recorded trial page. */
export function readInstatusAccount(): IInstatusAccount {
  return {
    pages: readInstatusFixture('pages'),
    components: readInstatusFixture('components'),
    outages: readInstatusFixture('outages'),
    incidents: readInstatusFixture('incidents'),
    maintenances: readInstatusFixture('maintenances'),
    templates: readInstatusFixture('templates'),
    notices: readInstatusFixture('general-notices'),
    metrics: null,
    people: null,
    unlistedIds: [],
  };
}

/** Where the public page lists its components. */
export const instatusPublicListPath = '/components.json';

/** @returns the components as the public page lists them: those of a group beside it. */
function listPublicComponents({ components, unlistedIds }: IInstatusAccount): string {
  const all = components.flatMap((one) => [
    one,
    ...((one.children ?? []) as readonly IJsonObject[]),
  ]);
  const shown = all.filter(({ id }) => typeof id === 'string' && !unlistedIds.includes(id));
  return JSON.stringify({
    components: shown.map(({ id, name, status }) => ({ id, name, status })),
  });
}

/** Where the public page says what is active. */
export const instatusSummaryPath = '/v3/summary.json';

/** @returns the summary, with the public maintenances that go on or are to come. */
function summarize({ maintenances, unlistedIds }: IInstatusAccount): string {
  const active = maintenances
    .filter(({ status }) => status !== 'COMPLETED')
    .filter(({ id }) => !unlistedIds.includes(id as string))
    .map(({ id, name }) => ({ id, name }));
  return JSON.stringify({ page: {}, activeMaintenances: active });
}

/** @returns whether a maintenance was over before it could begin. */
function isCalledOff({ resolved = null, start = null }: IJsonObject): boolean {
  return typeof resolved === 'string' && typeof start === 'string' && resolved < start;
}

/**
 * @returns what the page of a maintenance answers, as it was seen (raw 21 §1 and §5): 200 for a public one, the way to the front page for
 *   a private one, and 500 for one that was called off.
 */
function answerMaintenance(maintenance: IJsonObject, unlistedIds: readonly string[]): HostAnswer {
  if (unlistedIds.includes(maintenance.id as string)) {
    return { text: '<h1>Larkmoor</h1>', address: `https://${instatusPublicHost}/` };
  }
  if (isCalledOff(maintenance)) return { status: 500 };
  return { text: `<h1>${maintenance.name as string}</h1>` };
}

/**
 * @returns what the public page answers: its list of components, its summary, and of an incident everything that was written about it.
 */
export function createPublicPageRule(account: IInstatusAccount): HostRule {
  return (path) => {
    if (path === instatusPublicListPath) return { text: listPublicComponents(account) };
    if (path === instatusSummaryPath) return { text: summarize(account) };
    const { incidents, maintenances, unlistedIds } = account;
    const isAsked = ({ id }: IJsonObject): boolean => path === `/${id as string}`;
    const maintenance = maintenances.find(isAsked);
    if (maintenance !== undefined) return answerMaintenance(maintenance, unlistedIds);
    const updates = (incidents.find(isAsked)?.updates ?? []) as readonly IJsonObject[];
    return {
      text: updates.map(({ messageHtml }) => `<div>${messageHtml as string}</div>`).join(''),
    };
  };
}

/** What a spec makes the stand-in answer in place of the account; `null` for the account. */
type AnswerFirst = (path: string, request: IncomingMessage) => IStandInAnswer | null;

/** How often one address was asked for since a moment. */
interface IAddressCount {
  sinceMs: number;
  count: number;
}

/** Cuts a page as the real one does: at most a hundred rows, and page 0 is the first one too. */
function cutPage(rows: readonly IJsonObject[], query: URLSearchParams): IStandInAnswer {
  const size = Math.min(100, Number(query.get('per_page') ?? 50));
  const page = Math.max(1, Number(query.get('page') ?? 1));
  return { status: 200, body: rows.slice((page - 1) * size, page * size) };
}

/**
 * Instatus's API on a loopback port, as a real account was seen to answer (raw 20 and 21). It takes the calls of the real host; a
 * call to any other is an error, and so is any but a GET.
 *
 * @remarks
 * **Not seen, so not in its account:** a component that is hidden, a group without components, a maintenance that repeats or says
 * `INPROGRESS`, a private page, a metric. That a 429 has `Retry-After` is not seen either.
 */
export class InstatusStandIn implements IHttpRequester {
  /** Every request that came, in order. */
  readonly paths: string[] = [];

  /** The addresses that were asked for. */
  readonly urls: string[] = [];

  /** How many requests to one address it takes in five minutes. */
  requestsAtMost = 100;

  /** How often it said that there were too many. */
  busyCount = 0;

  private readonly counts = new Map<string, IAddressCount>();

  private readonly inner = new NodeHttpRequester({ nowMs: (): number => 0 });

  private readonly refusals = readInstatusFixture<IInstatusRefusals>('refusals');

  private constructor(
    private readonly server: Server,
    readonly account: IInstatusAccount,
    private readonly readNowMs: () => number,
  ) {}

  /**
   * Starts it; close it after the test.
   *
   * @param account - what it answers from.
   * @param readNowMs - the clock by which it counts the requests.
   */
  static async start(account: IInstatusAccount, readNowMs: () => number): Promise<InstatusStandIn> {
    const server = createServer((request, response) => {
      const path = request.url ?? '';
      standIn.paths.push(path);
      standIn.onRequest(path);
      const answer = standIn.answerFirst(path, request) ?? standIn.answer(path, request);
      response.writeHead(answer.status, answer.headers);
      response.end(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body));
    });
    const standIn = new InstatusStandIn(server, account, readNowMs);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return standIn;
  }

  /** What it answers instead; `null` for the account. */
  answerFirst: AnswerFirst = (): null => null;

  /** Is called when a request has come, before its answer. */
  onRequest: (path: string) => void = () => undefined;

  /** Where it listens. */
  get localOrigin(): string {
    return `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}`;
  }

  /** Stops it. */
  close(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  /** Sends a call for the real host here. */
  send(request: IMonitorHttpRequest, signal: AbortSignal): Promise<IMonitorHttpExchange> {
    this.urls.push(request.url);
    const { origin, pathname, search } = new URL(request.url);
    if (origin !== instatusOrigin) throw new Error(`A call to ${origin}.`);
    if (request.method !== 'GET') throw new Error(`A ${request.method} was sent.`);
    return this.inner.send({ ...request, url: `${this.localOrigin}${pathname}${search}` }, signal);
  }

  /** Answers from the account, with the headers that count the requests. */
  private answer(path: string, request: IncomingMessage): IStandInAnswer {
    if (request.headers.authorization !== `Bearer ${instatusStandInKey}`) {
      return this.refusals.badKey;
    }
    const { pathname, searchParams } = new URL(path, instatusOrigin);
    const { count, sinceMs } = this.countRequest(pathname);
    const resetSeconds = String(Math.ceil((sinceMs + limitWindowMs - this.readNowMs()) / 1_000));
    const headers = {
      'RateLimit-Limit': String(this.requestsAtMost),
      'RateLimit-Remaining': String(Math.max(0, this.requestsAtMost - count)),
      'RateLimit-Reset': resetSeconds,
      'x-instatus-key-name': 'A name that its owner chose',
      'x-instatus-key-role': 'EDITOR',
    };
    if (count > this.requestsAtMost) {
      this.busyCount += 1;
      const body = { error: { code: 'rate_limited', message: 'Too many requests.' } };
      return { status: 429, body, headers: { ...headers, 'Retry-After': resetSeconds } };
    }
    return { ...this.answerAddress(pathname, searchParams), headers };
  }

  private countRequest(address: string): IAddressCount {
    const nowMs = this.readNowMs();
    const known = this.counts.get(address);
    const isOver = known === undefined || nowMs >= known.sinceMs + limitWindowMs;
    const count = isOver ? { sinceMs: nowMs, count: 1 } : { ...known, count: known.count + 1 };
    this.counts.set(address, count);
    return count;
  }

  private answerAddress(address: string, query: URLSearchParams): IStandInAnswer {
    const { account, refusals } = this;
    if (address === '/v2/pages') return cutPage(account.pages, query);
    const [, version = '', pageId, list = ''] = address.split('/');
    const lists = new Map<string, readonly IJsonObject[] | null>([
      ['v2/components', account.components],
      ['v1/outages', account.outages],
      ['v1/incidents', account.incidents],
      ['v1/maintenances', account.maintenances],
      ['v1/templates', account.templates],
      ['v1/generic-notices', account.notices],
      ['v1/metrics', account.metrics],
      ['v2/subscribers', account.people],
    ]);
    const rows = lists.get(`${version}/${list}`);
    if (rows === undefined) return refusals.undocumentedAddress;
    if (!account.pages.some(({ id }) => id === pageId)) return refusals.otherPage;
    if (rows !== null) return cutPage(rows, query);
    return list === 'subscribers' ? refusals.roleSubscribers : refusals.roleMetrics;
  }
}
